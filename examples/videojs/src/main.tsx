import { createRoot } from "react-dom/client";
import { App } from "./app";
import "./style.css";

createRoot(document.querySelector("#root") as HTMLElement).render(<App />);
