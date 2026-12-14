import type {
  SidebarRowLayout,
  SidebarRowToken,
  SidebarRowVisibleLine,
} from "@t3tools/client-runtime/thread-row-layout";

export * from "@t3tools/client-runtime/thread-row-layout";

const SHARED_TEXT_CLASS_NAME = "min-w-0 max-w-max basis-0 grow-[100]";

export function groupedSidebarLines(layout: SidebarRowLayout, titleLine: SidebarRowVisibleLine) {
  const titleItems = layout[titleLine].filter(
    ({ id }) =>
      id !== "projectName" && id !== "pullRequest" && id !== "projectIcon" && id !== "time",
  );
  const providerOnTop = layout.top.some(({ id }) => id === "agents");
  let middle = titleItems;
  if (providerOnTop) {
    if (titleLine === "top") {
      middle = layout.top.filter(({ id }) => id !== "projectName" && id !== "pullRequest");
    } else {
      // The grouped title takes the project's place in the card header.
      const header = layout.top.filter(({ id }) =>
        ["projectIcon", "projectName", "agents", "spacer", "time"].includes(id),
      );
      const name = header.findIndex(({ id }) => id === "projectName");
      if (name === -1) {
        header.splice(header.findIndex(({ id }) => id === "projectIcon") + 1, 0, ...titleItems);
      } else {
        header.splice(name, 1, ...titleItems);
      }
      middle = header;
    }
  }
  const bottom = (["top", "middle", "bottom"] as const).flatMap((line) => {
    const items = layout[line].filter(({ id }) => {
      if (id === "pullRequest") return true;
      if (line === titleLine || id === "projectName" || id === "projectIcon" || id === "time")
        return false;
      return line !== "top" || !providerOnTop || (id !== "agents" && id !== "spacer");
    });
    return items.some(({ id }) => id !== "spacer") ? items : [];
  });
  return { top: [], middle, bottom };
}

/**
 * Text items split a crowded line evenly and give back what they don't need, so a short branch
 * keeps its full width beside a long project name. Spacers get only what the text leaves over.
 */
export function sidebarRowItemFlexClassName(token: SidebarRowToken, titleStretches: boolean) {
  switch (token.id) {
    case "spacer":
      return "min-w-0 flex-1";
    case "title":
      // A crowded line still leaves the title a few characters.
      return titleStretches
        ? "min-w-12 basis-0 grow-[100]"
        : "min-w-12 max-w-max basis-0 grow-[100]";
    case "projectName":
      return SHARED_TEXT_CLASS_NAME;
    case "branch":
    case "environment":
      return token.form === "compact" ? "shrink-0" : SHARED_TEXT_CLASS_NAME;
    default:
      return "shrink-0";
  }
}
