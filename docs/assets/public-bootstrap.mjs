import("./public.mjs").catch(()=>{
      document.getElementById("public-directory-status").textContent="The chapter directory is unavailable. Reload the page to try again.";
      document.getElementById("intake-status").textContent="Application availability could not be verified. Reload the page to try again.";
    });
