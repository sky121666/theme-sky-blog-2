import Alpine from "../common/alpine.ts";
import { prefersReducedMotion } from "../common/motion.ts";

export function registerTypewriterComponent() {
  Alpine.data("typewriter", (text: string = "", speed: number = 50) => ({
    _timerId: null as number | null,
    display: "",
    text,
    destroy() {
      if (this._timerId !== null) {
        window.clearInterval(this._timerId);
        this._timerId = null;
      }
    },
    init() {
      this.destroy();
      if (prefersReducedMotion()) {
        this.display = this.text;
        return;
      }
      const chars = Array.from(this.text);
      let idx = 0;
      this.display = "";
      this._timerId = window.setInterval(
        () => {
          if (idx < chars.length) this.display += chars[idx++];
          else this.destroy();
        },
        Number.isFinite(speed) ? Math.max(1, speed) : 50,
      );
    },
  }));
}
