import "./styles/tailwind.css";
import "./styles/main.css";

import { bootstrapRuntime } from "./common/runtime.ts";
import { registerAsciiTitleComponent } from "./features/ascii-title.ts";
import { registerFileListNavComponent } from "./features/file-list-nav.ts";
import { registerPostViewerComponent } from "./features/post-viewer.ts";
import { registerTerminalInputComponent } from "./features/terminal-input.ts";
import { registerTypewriterComponent } from "./features/typewriter.ts";

registerAsciiTitleComponent();
registerTypewriterComponent();
registerTerminalInputComponent();
registerFileListNavComponent();
registerPostViewerComponent();

bootstrapRuntime();
