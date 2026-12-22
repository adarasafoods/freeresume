# ResumeFlow

A free resume builder that runs entirely in the browser: https://adarasafoods.github.io/freeresume/

- 30 templates with live preview and automatic page breaks
- Saves in the browser (localStorage), with several resumes and backup files
- PDF with searchable text, plus Word, HTML, PNG and print
- Import from PDF, .docx or text
- Job description keyword match, writing checks and a cover letter template, all rule-based

No build step or backend. Serve the folder with any static server, e.g. `python3 -m http.server`.

| Path | Contents |
| --- | --- |
| `index.html` | Markup and styles |
| `app.js` | All behavior. Raise `?v=` in `index.html` when it changes |
| `lib/` | Third-party libraries: Font Awesome 6.4.0, html2canvas 1.4.1, jsPDF 2.5.2, PDF.js 4.10.38, DejaVu Sans |
