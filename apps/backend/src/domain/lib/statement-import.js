const { chargeFingerprint, priorStatementPayments } = require("./statement-prior-payments.js");
const { nextStatementPayment } = require("./pure/statement-payment-date.js");
const { DataRecord } = require("../../storage.cjs");
const { validateHistoricalPayment } = require("./pure/historical-payment.js");
const { prepareBackfill, saveBackfill } = require("./subscription-backfill.js");
const { recordCreatedPayment, recordLinkedPayment } = require("./statement-payment-origin.js");
const paymentMatches = require("./statement-payment-matches.js");
const { isYoutubeMembershipRow } = require("./pure/youtube-memberships.mjs");

const normalize = (value) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/ı/g, "i")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const fail = (code) => {
  throw new Error(code);
};
const sources = (payment) => {
  const value = payment.get("statement_sources");
  return Array.isArray(value)
    ? value.filter((key) => typeof key === "string")
    : [];
};
const validName = (name) =>
  typeof name === "string" && name.trim().length > 0 && name.trim().length <= 120;

function importStatement(app, owner, statement, body, now = new Date()) {
  if (
    !body ||
    !Array.isArray(body.groups) ||
    !body.groups.length ||
    body.groups.length > 3000
  )
    fail("statement_import_invalid");
  const source = statement.get("transactions");
  if (!Array.isArray(source)) fail("statement_import_invalid");
  const cancelled = require("./bank-statements.js").refundedStatementCharges(
    source,
  );
  const byId = new Map(source.map((row) => [row.id, row]));
  const seen = new Set();
  const prepared = body.groups.map((group) => {
    if (
      !group ||
      !Array.isArray(group.transaction_ids) ||
      !group.transaction_ids.length
    )
      fail("statement_import_invalid");
    const rows = group.transaction_ids
      .map((id) => {
        const row = byId.get(id);
        if (
          !row ||
          seen.has(id) ||
          cancelled.has(id) ||
          row.kind !== "charge" ||
          (row.category
            ? row.category !== "digital"
            : !row.subscription_service)
        )
          fail("statement_import_invalid");
        if (
          [row.merchant, row.subscription_service].some((value) =>
            /\byoutube\s*super(?:\s*chat)?\b/.test(normalize(value)),
          )
        )
          fail("statement_import_one_off");
        seen.add(id);
        const values = validateHistoricalPayment(
          {
            due_date: row.date,
            paid_date: row.date,
            amount: row.amount,
            utc_offset_minutes: body.utc_offset_minutes,
            paid_utc_offset_minutes: body.paid_offsets?.[id],
          },
          now,
          { limitToPastYear: false },
        );
        return { row, values };
      })
      .sort((a, b) => a.row.date.localeCompare(b.row.date));
    if (rows.some(({ row }) => row.currency !== rows[0].row.currency))
      fail("statement_import_currency");
    if (
      group.combine_dates != null &&
      (!Array.isArray(group.combine_dates) ||
        group.combine_dates.length > rows.length ||
        group.combine_dates.some(
          (date) =>
            typeof date !== "string" ||
            !rows.some(({ row }) => row.date === date),
        ))
    )
      fail("statement_import_invalid");
    if (group.payment_group != null && group.payment_group !== "youtube_memberships")
      fail("statement_import_invalid");
    if (group.payment_group === "youtube_memberships" &&
        (rows.some(({ row }) => !isYoutubeMembershipRow(row)) || group.historical_payments != null ||
          group.combine_dates?.length || group.subscription_update !== undefined))
      fail("statement_import_invalid");
    const update = group.subscription_update;
    if (update !== undefined && (
      !group.subscription_id || !update || typeof update !== "object" || Array.isArray(update) ||
      Object.keys(update).length !== 1 || !validName(update.name)
    )) fail("statement_import_invalid");
    if (group.subscription_id && group.new_subscription !== undefined)
      fail("statement_import_invalid");
    if (!group.subscription_id) {
      const config = group.new_subscription;
      if (
        !config ||
        !validName(config.name) ||
        config.price !== undefined ||
        (config.create_new !== undefined && typeof config.create_new !== "boolean") ||
        !Number.isInteger(config.frequency) ||
        config.frequency < 1 ||
        config.frequency > 365 ||
        typeof config.active !== "boolean"
      )
        fail("statement_import_invalid");
    }
    return { group, rows };
  });
  const decisions = paymentMatches.readDecisions(body.payment_matches, seen);
  const today = new Date(now.getTime() - body.utc_offset_minutes * 60000)
    .toISOString()
    .slice(0, 10);
  return app.runInTransaction((tx) => {
    const scheduleAnchors = new Map();
    const targets = new Map();
    const renames = [];
    const owned = (name) =>
      tx.findRecordsByFilter(name, "user = {:owner}", "", 0, 0, { owner });
    const subscriptions = owned("subscriptions");
    const currencies = owned("currencies");
    const household = owned("household");
    const defaultPayer =
      household.find((member) => member.getBool("is_main"))?.id ||
      household[0]?.id ||
      "";
    const relationIds = {
      category: new Set(owned("categories").map((record) => record.id)),
      payment_method: new Set(
        owned("payment_methods").map((record) => record.id),
      ),
    };
    const payments = owned("payment_records");
    const prior = priorStatementPayments(
      tx, owner, statement.getString("file_hash"), source, statement.getString("bank"),
    );
    const priorIds = new Set(prior.flatMap((payment) => payment.transaction_ids));
    const priorPaymentIds = new Set(prior.map((payment) => payment.payment_id));
    const paidPayments = paymentMatches.paidSnapshots(
      payments.filter((payment) => !priorPaymentIds.has(payment.id)),
    );
    // A later group can extend a payment saved by an earlier one. Keep the initial
    // creation decision and record only the final state of each surviving payment.
    const savedPayments = new Map();
    function trackPayment(payment, created = false) {
      const first = savedPayments.get(payment.id);
      savedPayments.set(payment.id, { payment, created: first?.created ?? created });
    }
    const reviews = [],
      linkedPayments = new Set();
    let requiresReview = false;
    const paymentsBySource = new Map();
    const paymentsByDay = new Map();
    const indexedDays = new Map();
    function indexPayment(payment) {
      if (payment.getString("paid_at"))
        for (const key of sources(payment)) paymentsBySource.set(key, payment);
      const key = `${payment.getString("subscription_id")}:${payment.getString("due_date").slice(0, 10)}`;
      const previousKey = indexedDays.get(payment.id);
      if (previousKey && previousKey !== key)
        paymentsByDay.set(
          previousKey,
          (paymentsByDay.get(previousKey) || []).filter(
            (record) => record.id !== payment.id,
          ),
        );
      const day = paymentsByDay.get(key) || [];
      if (!day.includes(payment)) day.push(payment);
      paymentsByDay.set(key, day);
      indexedDays.set(payment.id, key);
    }
    payments.forEach(indexPayment);
    const cycles = tx.findRecordsByFilter("cycles");
    const result = {
      subscriptions_created: 0,
      payments_imported: 0,
      payments_skipped: [...seen].filter((id) => priorIds.has(id)).length,
    };
    if (result.payments_skipped === seen.size) return result;
    const conflicts = new Map();
    const backfills = [];
    const documentPrefix = `[monline-statement:${statement.getString("file_hash")}:`;
    function markConflict(row, subscription, matches) {
      const add = (transaction) => {
        conflicts.set(transaction.id, {
          transaction_id: transaction.id,
          date: transaction.date,
          subscription_name: subscription.getString("name"),
        });
      };
      add(row);
      for (const payment of matches) {
        for (const key of sources(payment)) {
          if (!key.startsWith(documentPrefix) || !key.endsWith("]")) continue;
          const related = byId.get(key.slice(documentPrefix.length, -1));
          if (related && seen.has(related.id)) add(related);
        }
      }
    }
    for (const { group: request, rows: requested } of prepared) {
      // Recheck the stored links inside this transaction, before resolving an
      // editable subscription name, creating a schedule or filling past dates.
      let rows = requested.filter(({ row }) => !priorIds.has(row.id));
      if (!rows.length) continue;
      let group = request;
      if (group.payment_group === "youtube_memberships") {
        // The existing monthly reconciliation must confirm the full total.
        // Never replace an earlier month's amount with just the new charges.
        const months = new Set(rows.map(({ row }) => row.date.slice(0, 7)));
        const selected = new Set(requested.map(({ row }) => row.id));
        if (source.some((row) =>
          priorIds.has(row.id) && row.currency === rows[0].row.currency &&
          isYoutubeMembershipRow(row) && months.has(row.date.slice(0, 7)) && !selected.has(row.id)
        )) fail("statement_import_payment_changed");
        rows = requested.filter(({ row }) => months.has(row.date.slice(0, 7)));
        if (rows.length < requested.length && Array.isArray(group.membership_confirmations)) {
          const skippedMonths = new Set(requested.map(({ row }) => row.date.slice(0, 7))
            .filter((period) => !months.has(period)));
          group = {
            ...group,
            membership_confirmations: group.membership_confirmations.filter(
              (item) => !skippedMonths.has(item?.period),
            ),
          };
        }
      }
      for (const [field, ids] of Object.entries(relationIds)) {
        if (
          group[field] !== undefined &&
          (typeof group[field] !== "string" ||
            (group[field] && !ids.has(group[field])))
        )
          fail("statement_import_invalid");
      }
      const currency = currencies.find(
        (c) => c.getString("code").toUpperCase() === rows[0].row.currency,
      );
      if (!currency) fail("statement_import_currency");
      let subscription = group.subscription_id
        ? subscriptions.find((s) => s.id === group.subscription_id)
        : null;
      if (group.subscription_id && !subscription)
        fail("statement_import_invalid");
      const config = group.new_subscription;
      if (!group.subscription_id) {
        const matches = subscriptions.filter(
          (s) =>
            s.getString("record_type") !== "credit" &&
            s.getString("currency") === currency.id &&
            normalize(s.getString("name")) === normalize(config.name),
        );
        if (matches.length > 1) fail("statement_import_ambiguous");
        if (config.create_new && matches.length) fail("statement_import_ambiguous");
        subscription = matches[0] || null;
      }
      if (
        subscription &&
        (subscription.getString("currency") !== currency.id ||
          subscription.getString("record_type") === "credit")
      )
        fail("statement_import_currency");
      if (subscription) {
        if (targets.has(subscription.id) && (targets.get(subscription.id) || group.subscription_update))
          fail("statement_import_ambiguous");
        targets.set(subscription.id, group.subscription_update);
      }
      const category = group.category ?? subscription?.getString("category");
      if (!category || !relationIds.category.has(category))
        fail("statement_import_category_required");
      const cycle =
        !group.subscription_id && cycles.find((c) => c.id === config.cycle);
      if (
        !group.subscription_id &&
        (!cycle ||
          ![
            "Daily",
            "Weekly",
            "Monthly",
            "Last-Weekday",
            "Quarterly",
            "Half-Yearly",
            "Yearly",
          ].includes(cycle.getString("name")))
      )
        fail("statement_import_invalid");
      if (group.payment_group === "youtube_memberships") {
        const needsReview = require("./statement-membership-reconciliation.js").reconcileMemberships({
          tx, owner, statement, group, rows, currency, subscription, cycle, config, payments, decisions,
          linkedPayments, defaultPayer, reviews, indexPayment, result, today,
          trackPayment, forgetPayment: (payment) => savedPayments.delete(payment.id),
        });
        requiresReview ||= needsReview;
        paymentsBySource.clear();
        paymentsByDay.clear();
        indexedDays.clear();
        payments.forEach(indexPayment);
        continue;
      }
      let imported = false;
      let replayOnTarget = true;
      const combineDates = new Set(group.combine_dates || []);
      const batches = new Map();
      for (const entry of rows) {
        const key = combineDates.has(entry.row.date)
          ? `day:${entry.row.date}`
          : `row:${entry.row.id}`;
        const batch = batches.get(key) || [];
        batch.push(entry);
        batches.set(key, batch);
      }
      for (const batch of batches.values()) {
        const pending = [];
        for (const entry of batch) {
          const { row } = entry;
          const origin = `${documentPrefix}${row.id}]`;
          const fingerprint = chargeFingerprint(statement.getString("bank"), row);
          const byFingerprint = paymentsBySource.get(fingerprint);
          if (byFingerprint && !sources(byFingerprint).some((key) => key.startsWith(documentPrefix))) {
            if (byFingerprint.getString("subscription_id") !== subscription?.id)
              replayOnTarget = false;
            else {
              byFingerprint.set("statement_sources", [
                ...new Set([...sources(byFingerprint), origin]),
              ]);
              tx.save(byFingerprint);
              trackPayment(byFingerprint);
              indexPayment(byFingerprint);
            }
            result.payments_skipped++;
            continue;
          }
          pending.push({ ...entry, origin, fingerprint });
        }
        if (!pending.length) continue;
        const row = pending[0].row;
        const values = {
          ...pending[0].values,
          amount:
            pending.reduce(
              (total, entry) => total + Math.round(entry.row.amount * 100),
              0,
            ) / 100,
        };
        const markers = pending.flatMap((entry) => [
          entry.origin,
          entry.fingerprint,
        ]);
        if (!subscription) {
          subscription = new DataRecord(
            tx.findCollectionByNameOrId("subscriptions"),
          );
          const latest = rows.at(-1).row;
          for (const [key, value] of Object.entries({
            user: owner,
            name: config.name.trim(),
            record_type: "expense",
            currency: currency.id,
            price: combineDates.has(latest.date)
              ? rows
                  .filter((entry) => entry.row.date === latest.date)
                  .reduce(
                    (total, entry) =>
                      total + Math.round(entry.row.amount * 100),
                    0,
                  ) / 100
              : latest.amount,
            cycle: cycle.id,
            frequency: config.frequency,
            start_date: rows[0].row.date,
            statement_imported: true,
            next_payment: nextStatementPayment(latest.date, today),
            inactive: !config.active,
            auto_renew: config.active,
            auto_mark_paid: false,
            notify: false,
            category: group.category ?? "",
            payment_method: group.payment_method ?? "",
            payer: defaultPayer,
          }))
            subscription.set(key, value);
          tx.save(subscription);
          subscriptions.push(subscription);
          result.subscriptions_created++;
        }
        const matches =
          paymentsByDay.get(`${subscription.id}:${row.date}`) || [];
        if (matches.some((payment) => priorPaymentIds.has(payment.id))) {
          for (const entry of pending) markConflict(entry.row, subscription, matches);
          continue;
        }
        const extendsCombinedDay =
          combineDates.has(row.date) &&
          matches.length === 1 &&
          sources(matches[0]).some((key) => key.startsWith(documentPrefix));
        if (!extendsCombinedDay) {
          const choice = decisions.get(
            paymentMatches.keyFor(pending.map((entry) => entry.row.id)),
          );
          const review = paymentMatches.paymentReview(
            statement,
            subscription,
            pending,
            values.amount,
            paidPayments,
          );
          if (review) {
            reviews.push(review);
            if (!choice || choice.review_token !== review.review_token) {
              requiresReview = true;
              continue;
            }
            if (choice.payment_id !== null) {
              if (
                !review.candidates.some(
                  (candidate) => candidate.payment_id === choice.payment_id,
                )
              )
                fail("statement_import_payment_changed");
              if (linkedPayments.has(choice.payment_id))
                fail("statement_import_payment_reused");
              const existing = payments.find(
                (payment) => payment.id === choice.payment_id,
              );
              if (!existing) fail("statement_import_payment_changed");
              const previousDate = existing.getString("due_date").slice(0, 10);
              if (
                previousDate !== row.date &&
                !existing.getString("scheduled_date")
              )
                existing.set("scheduled_date", previousDate);
              existing.set("due_date", values.due_date);
              existing.set("paid_at", values.paid_at);
              existing.set("auto_paid", false);
              existing.set("statement_sources", [
                ...new Set([...sources(existing), ...markers]),
              ]);
              tx.save(existing);
              trackPayment(existing);
              indexPayment(existing);
              linkedPayments.add(existing.id);
              imported = true;
              result.payments_skipped += pending.length;
              continue;
            }
            if (matches.some((payment) => payment.getString("paid_at"))) {
              for (const entry of pending)
                markConflict(entry.row, subscription, matches);
              continue;
            }
          } else if (choice?.payment_id) {
            fail("statement_import_payment_changed");
          }
        }
        const markBatchConflict = () => {
          for (const entry of pending)
            markConflict(entry.row, subscription, matches);
        };
        const paid = matches.filter((p) => p.getString("paid_at"));
        let mergeTarget = null;
        if (paid.length) {
          const originalRows =
            matches.length === 1
              ? [
                  ...new Set(
                    sources(paid[0])
                      .filter(
                        (key) =>
                          key.startsWith(documentPrefix) && key.endsWith("]"),
                      )
                      .map((key) => key.slice(documentPrefix.length, -1)),
                  ),
                ].map((id) => byId.get(id))
              : [];
          const originalTotal =
            originalRows.reduce(
              (total, entry) => total + Math.round((entry?.amount || 0) * 100),
              0,
            ) / 100;
          if (
            combineDates.has(row.date) &&
            originalRows.length > 0 &&
            originalRows.every(
              (entry) =>
                entry &&
                entry.kind === "charge" &&
                entry.date === row.date &&
                entry.currency === row.currency,
            ) &&
            Math.abs(Number(paid[0].get("amount")) - originalTotal) < 0.00001
          ) {
            mergeTarget = paid[0];
            values.amount =
              (Math.round(originalTotal * 100) +
                Math.round(values.amount * 100)) /
              100;
          } else {
            if (
              matches.length !== 1 ||
              paid.some((p) =>
                sources(p).some((key) =>
                  key.startsWith(
                    `[monline-statement:${statement.getString("file_hash")}:`,
                  ),
                ),
              ) ||
              !paid.every(
                (p) =>
                  Math.abs(Number(p.get("amount")) - values.amount) < 0.00001,
              )
            ) {
              markBatchConflict();
              continue;
            }
            paid[0].set("statement_sources", [
              ...new Set([...sources(paid[0]), ...markers]),
            ]);
            tx.save(paid[0]);
            trackPayment(paid[0]);
            indexPayment(paid[0]);
            imported = true;
            result.payments_skipped += pending.length;
            continue;
          }
        }
        if (matches.length > 1) {
          markBatchConflict();
          continue;
        }
        const previousPayment = mergeTarget || matches[0];
        const payment = previousPayment ||
          new DataRecord(tx.findCollectionByNameOrId("payment_records"));
        const note = payment.getString("notes");
        for (const [key, value] of Object.entries({
          ...values,
          user: owner,
          subscription_id: subscription.id,
          notes: [
            note,
            ...pending.map(
              ({ row }) =>
                `${statement.getString("bank")} · ${row.merchant} · ${row.amount.toFixed(2)} ${row.currency}`,
            ),
          ]
            .filter(Boolean)
            .join("\n"),
          statement_sources: [...new Set([...sources(payment), ...markers])],
        }))
          payment.set(key, value);
        tx.save(payment);
        trackPayment(payment, !previousPayment);
        indexPayment(payment);
        imported = true;
        result.payments_imported++;
      }
      const explicitTarget = group.subscription_update || config?.create_new;
      if (imported && !replayOnTarget && explicitTarget) {
        for (const { row } of rows) markConflict(row, subscription, []);
        continue;
      }
      if (!imported && (!replayOnTarget || explicitTarget))
        continue;
      if (subscription) {
        const previous = scheduleAnchors.get(subscription.id);
        const latest = rows.at(-1).row.date;
        if (!previous || latest > previous.date)
          scheduleAnchors.set(subscription.id, { subscription, date: latest });
        if (imported && group.subscription_update)
          renames.push([subscription, group.subscription_update.name.trim()]);
        let changed = false;
        if (!subscription.getBool("statement_imported")) {
          subscription.set("statement_imported", true);
          changed = true;
        }
        if (!subscription.getString("payer") && defaultPayer) {
          subscription.set("payer", defaultPayer);
          changed = true;
        }
        for (const field of Object.keys(relationIds)) {
          if (
            group[field] !== undefined &&
            subscription.getString(field) !== group[field]
          ) {
            subscription.set(field, group[field]);
            changed = true;
          }
        }
        if (changed) tx.save(subscription);
      }
      if (group.historical_payments != null) {
        if (!subscription) fail("statement_import_invalid");
        const schedule = new DataRecord(subscription.collection(), {
          ...subscription.publicExport(),
          start_date: rows[0].row.date,
          next_payment: rows[0].row.date,
        });
        const history = prepareBackfill(
          tx,
          schedule,
          group.historical_payments,
          now,
        );
        const statementDates = new Set(rows.map(({ row }) => row.date));
        if (history.some((payment) => statementDates.has(payment.due_date)))
          fail("backfill_invalid_selection");
        backfills.push({
          subscription,
          payments: history.map((payment) => ({
            ...payment,
            notes: `[monline-statement-backfill:${statement.id}]`,
          })),
        });
      }
    }
    if (requiresReview) {
      const error = new Error("statement_import_payment_review");
      error.payment_reviews = reviews;
      throw error;
    }
    if (conflicts.size) {
      const error = new Error("statement_import_conflict");
      error.conflicts = [...conflicts.values()];
      throw error;
    }
    // Resolve every target against its original name before applying edits.
    for (const [subscription, name] of renames) {
      if (subscriptions.some((other) =>
        other.id !== subscription.id && other.getString("record_type") !== "credit" &&
        other.getString("currency") === subscription.getString("currency") &&
        normalize(other.getString("name")) === normalize(name),
      )) fail("statement_import_ambiguous");
      subscription.set("name", name);
      tx.save(subscription);
    }
    for (const backfill of backfills) {
      const saved = saveBackfill(tx, backfill.subscription, backfill.payments, { trackPayment, priorPaymentIds });
      result.payments_imported += saved;
      result.payments_skipped += backfill.payments.length - saved;
    }
    for (const { subscription, date } of scheduleAnchors.values()) {
      const next = nextStatementPayment(date, today);
      if (subscription.getString("next_payment").slice(0, 10) !== next) {
        subscription.set("next_payment", next);
        tx.save(subscription);
      }
    }
    for (const { payment, created } of savedPayments.values()) {
      if (created) recordCreatedPayment(tx, statement, payment);
      else recordLinkedPayment(tx, statement, payment);
    }
    if (statement.getBool("tracking_hidden")) {
      statement.set("tracking_hidden", false);
      tx.save(statement);
    }
    return result;
  });
}
module.exports = { importStatement };
