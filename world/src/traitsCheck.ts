import { sampleTraitsView } from "@pips/shared";
import "./style.css";
import "./shell.css";
import "./traits.css";
import { bindTraits, paintTraits, showTraitsTab, traitsShell } from "./traitsPanel";

const root = document.getElementById("traits-root");
if (!root) throw new Error("Missing #traits-root");
root.innerHTML = traitsShell(false, true);
bindTraits(root);
paintTraits(sampleTraitsView());

const tab = new URLSearchParams(location.search).get("tab");
if (tab === "now" || tab === "personality" || tab === "journey" || tab === "system") showTraitsTab(tab);
