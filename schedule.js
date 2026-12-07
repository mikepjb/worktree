(() => {
  "use strict";

  const view_key = "worktree-schedule-view";
  const day_ms = 86400000;

  function minutes(value) {
    if (Array.isArray(value) && (value.length !== 4 || value.some((byte) => !Number.isInteger(byte) || byte < 48 || byte > 57))) {
      throw new Error("Invalid schedule time bytes.");
    }
    const text = Array.isArray(value) ? String.fromCharCode(...value) : value;
    if (typeof text !== "string" || !/^\d{4}$/.test(text)) throw new Error("Invalid schedule time.");
    const hour = Number(text.slice(0, 2)), minute = Number(text.slice(2));
    if (hour > 23 || minute > 59 || minute % 15) throw new Error("Invalid schedule quarter.");
    return hour * 60 + minute;
  }

  function day_number(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Invalid schedule date.");
    const timestamp = Date.parse(`${value}T00:00:00Z`);
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) {
      throw new Error("Invalid schedule date.");
    }
    return timestamp / day_ms;
  }

  function parse(content) {
    if (typeof content !== "string" || content.length > 1024 * 1024 || new TextEncoder().encode(content).length > 1024 * 1024) {
      throw new Error("schedule.json exceeds the 1 MiB limit.");
    }
    const schedule = JSON.parse(content);
    if (!schedule || typeof schedule !== "object" || Array.isArray(schedule)) throw new Error("Invalid schedule.json.");
    for (const key of ["actions", "blocks", "tasks"]) {
      if (schedule[key] === undefined) schedule[key] = [];
      if (!Array.isArray(schedule[key]) || schedule[key].length > 4096) throw new Error(`Invalid schedule ${key}.`);
      for (const record of schedule[key]) {
        if (!record || typeof record.name !== "string" || !record.name.length || new TextEncoder().encode(record.name).length > 256) {
          throw new Error("Invalid schedule name.");
        }
        if (key === "tasks") continue;
        const start = record.when?.start, end = record.when?.end;
        if (key === "blocks") { minutes(start); minutes(end); continue; }
        const start_instant = day_number(start?.date) * 1440 + minutes(start?.time);
        const end_instant = day_number(end?.date) * 1440 + minutes(end?.time);
        if (end_instant <= start_instant) throw new Error("Invalid schedule time range.");
      }
    }
    return schedule;
  }

  function cells(schedule, day) {
    const day_start = day_number(day) * 1440;
    const result = Array.from({ length: 72 }, () => ({ name: "", kind: "empty" }));
    for (const block of schedule.blocks) {
      const start = minutes(block.when.start), end = minutes(block.when.end);
      result.forEach((cell, index) => {
        const minute = 240 + index * 15;
        const inside = start <= end ? minute >= start && minute < end : minute >= start || minute < end;
        if (inside) result[index] = { name: block.name, kind: "block" };
      });
    }
    for (const action of schedule.actions) {
      const start = day_number(action.when.start.date) * 1440 + minutes(action.when.start.time);
      const end = day_number(action.when.end.date) * 1440 + minutes(action.when.end.time);
      result.forEach((cell, index) => {
        const instant = day_start + 240 + index * 15;
        if (instant >= start && instant < end) result[index] = { name: action.name, kind: "action" };
      });
    }
    return result;
  }

  function node(tag, class_name, text) {
    const result = document.createElement(tag);
    if (class_name) result.className = class_name;
    if (text !== undefined) result.textContent = text;
    return result;
  }

  function render_hours(schedule, day, view) {
    const container = node("div", `schedule-hours schedule-${view}`);
    const quarters = cells(schedule, day);
    const now = new Date(), today = now.toISOString().slice(0, 10);
    for (let hour = 4; hour <= 21; hour += 1) {
      const text = `${String(hour).padStart(2, "0")}:00`;
      const section = node("section", "schedule-hour");
      section.setAttribute("aria-label", text);
      if (day === today && hour === now.getUTCHours()) section.classList.add("is-current-hour");
      section.append(node("h2", "schedule-hour-label", text));
      const group = node("div", "schedule-quarters");
      for (let quarter = 0; quarter < 4; quarter += 1) {
        const cell = quarters[(hour - 4) * 4 + quarter];
        const time = `${text.slice(0, 2)}:${String(quarter * 15).padStart(2, "0")}`;
        const item = node("div", `schedule-quarter is-${cell.kind}`);
        item.setAttribute("aria-label", `${time} ${cell.name || "Free"}`);
        item.append(node("span", "schedule-quarter-time", time), node("span", "schedule-quarter-name", cell.name || "—"));
        group.append(item);
      }
      section.append(group); container.append(section);
    }
    return container;
  }

  function render(schedule) {
    const content = document.createDocumentFragment();
    content.append(node("h1", "", "Schedule"), node("p", "page-description", "Quarter-hour schedule · 04:00–22:00 UTC. Actions take precedence over daily blocks."));
    if (!schedule) {
      content.append(node("p", "empty-state", "No cached schedule yet. Refresh a repository containing schedule.json."));
      return content;
    }
    let day = new Date().toISOString().slice(0, 10);
    let view = localStorage.getItem(view_key) === "cards" ? "cards" : "rows";
    const controls = node("div", "schedule-controls"), date = node("input");
    date.type = "date"; date.value = day; date.min = "1970-01-01"; date.max = "9999-12-31";
    date.setAttribute("aria-label", "Schedule date");
    const views = node("div", "task-filters"), display = node("div");
    function redraw() { display.replaceChildren(render_hours(schedule, day, view)); }
    for (const [key, label] of [["rows", "Quarter rows"], ["cards", "Hour cards"]]) {
      const button = node("button", "", label); button.type = "button";
      button.setAttribute("aria-pressed", String(view === key));
      button.addEventListener("click", () => {
        view = key; localStorage.setItem(view_key, view);
        for (const other of views.children) other.setAttribute("aria-pressed", String(other === button));
        redraw();
      });
      views.append(button);
    }
    date.addEventListener("change", () => { if (date.validity.valid && date.value) { day = date.value; redraw(); } });
    controls.append(date, views); content.append(controls, display); redraw();
    return content;
  }

  window.worktreeSchedule = Object.freeze({ parse, cells, render });
})();
