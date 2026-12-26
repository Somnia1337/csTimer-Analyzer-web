import { dlg, groups } from "../dialogs.js";
import { setLanguage, t } from "../locale.js";
import { groupIndex, jump, render, show, total, viewAction } from "../scripts.js";
import { localCalendar } from "../stats.js";
import { $ } from "../ui-manager.js";

const root = document.documentElement;
setLanguage(root.lang);
const data = JSON.parse($("snapshot").textContent);
$("snapshot").remove();
if (data.groups[0].dates) localCalendar(data);
show({ ...data, readOnly: true }, "");
document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-act]");
  if (!button) return;
  const { act, id } = button.dataset;
  if (act === "close") dlg.close();
  else if (act === "groups") groups(data.groups, groupIndex, total());
  else if (act === "lang" || act === "theme") {
    if (act === "lang") setLanguage(t("en", "zh-CN"));
    else root.classList.toggle("light");
    render();
  } else viewAction(act, id);
});
document.addEventListener("keydown", (e) => {
  if (dlg.open || e.altKey || e.metaKey || e.ctrlKey || e.target.closest("input,canvas,#cursor"))
    return;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    jump(groupIndex + (e.key === "ArrowRight" ? 1 : -1));
  }
});
