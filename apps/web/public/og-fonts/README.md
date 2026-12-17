Static Inter (latin subset, weights 400, 700 and 900) for images drawn with
`next/og` (the year recap share cards), which cannot read the variable woff2
files in `src/fonts/inter`. Unmodified Google Fonts files (Inter v21, the
`.woff` Google serves to browsers without woff2 support). Kept under `public/`
because the production image ships `public/` but not `src/`; the route reads
them from the server's working directory. License: `OFL.txt` (SIL Open Font
License 1.1).
