export function normalizeSpreadsheetNumberFormats(styles: string) {
  const customFormats = new Map<number, number>();
  let nextFormat = 164;
  styles = styles.replace(
    /<numFmt\b([^>]*?)numFmtId="(\d+)"([^>]*?)\/>/g,
    (_tag, before, id, after) => {
      const number = nextFormat++;
      customFormats.set(Number(id), number);
      return `<numFmt${before}numFmtId="${number}"${after}/>`;
    },
  );
  const originalFormats = [
    ...(styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] || "").matchAll(
      /<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g,
    ),
  ].map((match) => {
    const id = Number(match[1].match(/numFmtId="(\d+)"/)?.[1] || 0);
    return customFormats.get(id) ?? id;
  });
  return { styles, originalFormats };
}
