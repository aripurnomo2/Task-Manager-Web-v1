import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/shell.css";
import "./styles/settings.css";
import "./styles/admin.css";
import "./styles/tasks.css";
import "./styles/dashboard.css";
import "./styles/capacity.css";
import "./styles/export.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
