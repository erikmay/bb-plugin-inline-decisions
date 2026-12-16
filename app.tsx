// Decisions — frontend.
//
// Renders `decision` and `decisions` fenced code blocks in assistant messages
// as interactive decision cards, and coordinates choices across one or many
// blocks into a single sticky action bar above the thread composer.
import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { DecisionBlock } from "./components/DecisionBlock";
import { DecisionsBanner } from "./components/DecisionsBanner";

export default definePluginApp((app) => {
  app.slots.experimental_codeFenceRenderer({
    id: "decisions",
    languages: ["decision", "decisions"],
    component: DecisionBlock,
  });

  app.composer.customize({
    id: "decisions",
    scopes: ["thread"],
    banners: [
      {
        id: "staged-decisions",
        chrome: "bare",
        component: DecisionsBanner,
      },
    ],
  });
});
