export function initTaskListInteraction() {
  for (const item of document.querySelectorAll<HTMLElement>('ul[data-type="taskList"] li[data-type="taskItem"]')) {
    const label = item.querySelector<HTMLLabelElement>("label");
    if (!label) continue;
    const checkbox = item.querySelector<HTMLInputElement>('input[type="checkbox"]');

    if (checkbox) {
      for (const attr of ["role", "aria-checked", "aria-disabled", "aria-label", "tabindex"])
        label.removeAttribute(attr);
      item.setAttribute("data-checked", String(checkbox.checked));
      if (checkbox.dataset.boundTaskList !== "true") {
        checkbox.dataset.boundTaskList = "true";
        checkbox.addEventListener("change", () => item.setAttribute("data-checked", String(checkbox.checked)));
      }
      continue;
    }
    if (label.dataset.boundTaskList === "true") continue;

    const toggle = () => {
      const next = String(item.getAttribute("data-checked") !== "true");
      item.setAttribute("data-checked", next);
      label.setAttribute("aria-checked", next);
    };
    label.dataset.boundTaskList = "true";
    label.setAttribute("role", "checkbox");
    label.setAttribute("aria-checked", String(item.getAttribute("data-checked") === "true"));
    label.setAttribute("aria-label", label.textContent?.trim() || "Toggle task");
    label.tabIndex = 0;
    label.addEventListener("click", (e) => (e.preventDefault(), toggle()));
    label.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        toggle();
      }
    });
  }
}
