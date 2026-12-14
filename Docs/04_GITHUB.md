# MY_IA — 04 GitHub (repo privado MY_IA, independiente)

Verificado: `gh` no está instalado y Git no tiene identidad (`user.name/email` vacíos), así que **aún no existe** el repo MY_IA ni se ha podido listar/verificar GALAX-PC-REPAIR desde aquí. No se ha tocado ese proyecto (no hay carpeta suya en D:\\).

## Cuando autorices (una sola vez)
```powershell
winget install --id GitHub.cli
gh auth login            # elige tu cuenta; no compartas tokens por chat
git config --global user.name "TU_NOMBRE"
git config --global user.email "TU_EMAIL"
```

## Enlace de vista previa (pedido por el usuario)

URL objetivo: **https://galanespacial.github.io/My_IA/Docs/My_IA_preview.html**
Dirección oficial única de la vista previa: **https://galanespacial.github.io/My_IA/Docs/My_IA_preview.html** (en vivo con Pages; ya no se usa ninguna ruta local de archivo para abrirla). El `index.html` raíz del repo redirige a esa misma página dentro del sitio.

Comprobado el 2026-12-14: la URL devuelve **404** (el repo/Pages aún no está publicado; no se afirma que esté viva). Para que responda exactamente ahí:

1. Crea el repo privado `galanespacial/MY_IA` y sube este proyecto (abajo).
2. En GitHub: repo → **Settings → Pages → Build and deployment → Deploy from a branch → `main` → `/(root)`** (desde la raíz, para que la ruta incluya `/Docs/`).
3. Espera 1–2 minutos y abre la URL. Si prefieres Pages desde `/docs`, la URL sería sin el prefijo `Docs/` — por eso el origen correcto es la **raíz**.

## Crear el repo (tras lo anterior)
```powershell
cd D:\My_AI
git init -b main
gh repo create MY_IA --private --source=. --remote=origin --push
```
`.gitignore` ya excluye `Modelos_AI\` (650+ GB), `Proyectos\`, `.env`, `node_modules`, `dist`, `*.glb`, instaladores y datos del runtime. Nombre exacto: **MY_IA**. Prohibido tocar GALAX-PC-REPAIR (regla 1).

Ramas: `main` (estable) + `feat/<etapa>` por sesión. Tests: `npm run test` en la raíz ejecuta el smoke test del backend.
