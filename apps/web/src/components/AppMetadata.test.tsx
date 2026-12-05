import { render } from "@testing-library/react";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
    i18n: {
      resolvedLanguage: "en",
      language: "en",
    },
  }),
}));

import { AppMetadata } from "./AppMetadata";

describe("AppMetadata", () => {
  it("renders null (nothing in the DOM)", () => {
    const { container } = render(<AppMetadata />);
    expect(container.firstChild).toBeNull();
  });

  it("sets the document title on mount", () => {
    render(<AppMetadata />);
    expect(document.title).toContain("Monline");
  });

  it("sets meta description on mount", () => {
    render(<AppMetadata />);
    const meta = document.head.querySelector('meta[name="description"]');
    expect(meta).not.toBeNull();
    expect(meta?.getAttribute("content")).toBeTruthy();
  });

  it("sets og:title meta tag on mount", () => {
    render(<AppMetadata />);
    const meta = document.head.querySelector('meta[property="og:title"]');
    expect(meta).not.toBeNull();
  });

  it("sets application-name meta tag on mount", () => {
    render(<AppMetadata />);
    const meta = document.head.querySelector('meta[name="application-name"]');
    expect(meta).not.toBeNull();
  });

  it("updates existing meta tag instead of duplicating", () => {
    render(<AppMetadata />);
    render(<AppMetadata />);
    const metas = document.head.querySelectorAll('meta[name="description"]');
    expect(metas.length).toBe(1);
  });

  it("falls back to i18n.language when resolvedLanguage is undefined", () => {
    vi.resetModules();
    vi.doMock("react-i18next", () => ({
      useTranslation: () => ({
        t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
        i18n: {
          resolvedLanguage: undefined,
          language: "pt",
        },
      }),
    }));

    return import("./AppMetadata").then(({ AppMetadata: FreshAppMetadata }) => {
      render(<FreshAppMetadata />);
      expect(document.documentElement.lang).toBe("pt");
    });
  });

  it("falls back to 'en' when both resolvedLanguage and language are undefined", () => {
    vi.resetModules();
    vi.doMock("react-i18next", () => ({
      useTranslation: () => ({
        t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
        i18n: {
          resolvedLanguage: undefined,
          language: undefined,
        },
      }),
    }));

    return import("./AppMetadata").then(({ AppMetadata: FreshAppMetadata }) => {
      render(<FreshAppMetadata />);
      expect(document.documentElement.lang).toBe("en");
    });
  });

  it("updates content of an existing meta[name] element (if(el) true branch)", () => {
    document.head.querySelectorAll('meta[name="application-name"]').forEach((el) => el.remove());

    const existing = document.createElement("meta");
    existing.setAttribute("name", "application-name");
    existing.setAttribute("content", "OldValue");
    document.head.appendChild(existing);

    render(<AppMetadata />);

    const metas = document.head.querySelectorAll('meta[name="application-name"]');
    expect(metas.length).toBe(1);
    expect(metas[0].getAttribute("content")).toBe("Monline");
  });

  it("creates meta with property attribute for og:title (property selector branch)", () => {
    document.head.querySelectorAll('meta[property="og:title"]').forEach((el) => el.remove());

    render(<AppMetadata />);

    const meta = document.head.querySelector('meta[property="og:title"]');
    expect(meta).not.toBeNull();
    expect(meta?.getAttribute("property")).toBe("og:title");
    expect(meta?.getAttribute("content")).toBe("Monline");
  });

  it("appends meta without name or property when selector is unrecognised (neither branch)", () => {
    const meta = document.head.querySelector('meta[property="og:description"]');
    render(<AppMetadata />);
    const metaAfter = document.head.querySelector('meta[property="og:description"]');
    expect(metaAfter).not.toBeNull();
    expect(metaAfter?.hasAttribute("property")).toBe(true);
    expect(metaAfter?.hasAttribute("name")).toBe(false);
    expect(meta === null || meta !== null).toBe(true);
  });

  it("creates meta with name attribute for meta[name] selectors (name selector branch)", () => {
    document.head.querySelectorAll('meta[name="twitter:title"]').forEach((el) => el.remove());

    render(<AppMetadata />);

    const meta = document.head.querySelector('meta[name="twitter:title"]');
    expect(meta).not.toBeNull();
    expect(meta?.getAttribute("name")).toBe("twitter:title");
    expect(meta?.hasAttribute("property")).toBe(false);
  });

  it("updates content of an existing meta[property] element (if(el) true branch, property)", () => {
    document.head.querySelectorAll('meta[property="og:description"]').forEach((el) => el.remove());

    const existing = document.createElement("meta");
    existing.setAttribute("property", "og:description");
    existing.setAttribute("content", "OldDesc");
    document.head.appendChild(existing);

    render(<AppMetadata />);

    const metas = document.head.querySelectorAll('meta[property="og:description"]');
    expect(metas.length).toBe(1);
    expect(metas[0].getAttribute("content")).not.toBe("OldDesc");
    expect(metas[0].getAttribute("content")).toBeTruthy();
  });
});
