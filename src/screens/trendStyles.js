export const stack = { display: "grid", gap: 12, minWidth: 0 };
export const card = {
  minWidth: 0, padding: 16, borderRadius: 18, border: "1px solid var(--pc-border)",
  background: "var(--pc-surface)", overflowWrap: "anywhere",
};
export const heading = { margin: 0, fontSize: "1.125rem", lineHeight: 1.3, fontWeight: 800 };
export const muted = { color: "var(--pc-muted)", fontSize: ".8125rem" };
export const action = {
  minWidth: 44, minHeight: 44, font: "inherit", fontWeight: 800, color: "var(--pc-protein)",
  border: 0, background: "transparent", cursor: "pointer",
};
export const rounded = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 0 }).format;
export const shortDate = date => `${Number(date.slice(8))}.${Number(date.slice(5, 7))}`;
