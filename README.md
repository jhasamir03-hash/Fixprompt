# FixPrompt: deploy on Vercel (phone steps)

Files: index.html, favicon.svg, og-image.png, vercel.json. No build step.

1. GitHub: tap +, then New repository. Name it fixprompt. Create.
2. Add file, then Upload files. Pick all 4 files. Commit to main.
3. Vercel: Add New, then Project. Import fixprompt.
   - Framework Preset: Other
   - Leave Build Command and Output Directory empty
   - Tap Deploy
4. When it's live, copy your address (for example fixprompt.vercel.app).
5. On GitHub, open index.html, tap the pencil, and replace YOUR-SITE.vercel.app
   with your address (it appears twice). Commit. This makes link previews work.
6. Feedback button: at the top of the script in index.html, set
   const FEEDBACK_URL="your link here";
