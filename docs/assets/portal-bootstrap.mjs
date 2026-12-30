import("./app.mjs").catch(() => {
      const state = document.getElementById("initial-state");
      state.replaceChildren(document.createTextNode("Unable to load the portal. Check your internet connection and reload the page."));
    });
