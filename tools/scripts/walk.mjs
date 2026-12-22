export default async ({ page, settle, shot }) => {
  const list = [['07-central', 'central', 14.5], ['09-mongkok', 'mongkok', 20], ['10-temple', 'temple', 12], ['08-nathan', 'nathan', 17.3]];
  for (const [name, id, hour] of list) {
    await page.evaluate(([i, h]) => { const a = window.__app; a.env.hour = h; a.walkTo(i); }, [id, hour]);
    await settle(2800);
    await shot(name);
  }
};
