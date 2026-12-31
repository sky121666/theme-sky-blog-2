const INTERACTIVE_SELECTOR =
  "a[href],audio[controls],button,input,label[for],select,summary,textarea,video[controls],[contenteditable]:not([contenteditable='false']),[tabindex]:not([tabindex='-1']),[role='button'],[role='checkbox'],[role='combobox'],[role='link'],[role='listbox'],[role='menuitem'],[role='radio'],[role='slider'],[role='switch'],[role='textbox']";

export function isInteractiveEventTarget(event: Event) {
  const main = document.getElementById("main");
  return event.composedPath().some((t) => t instanceof Element && t !== main && t.matches(INTERACTIVE_SELECTOR));
}

export function hasIgnoredKeyboardModifiers(event: KeyboardEvent) {
  return event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey;
}

export function shouldIgnoreGlobalKeyboardEvent(event: KeyboardEvent) {
  return hasIgnoredKeyboardModifiers(event) || isInteractiveEventTarget(event);
}
