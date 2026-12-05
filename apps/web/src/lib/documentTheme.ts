export function setDocumentTheme(dark: boolean) {
  const root = document.documentElement;
  if (root.classList.contains("dark") === dark) return;
  root.setAttribute("data-theme-changing", "");
  root.classList.toggle("dark", dark);
  void root.offsetHeight;
  root.removeAttribute("data-theme-changing");
}
