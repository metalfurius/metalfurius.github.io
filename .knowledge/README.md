# Project knowledge

Estado: **maintenance**; confirmado por el propietario.

La documentación y los criterios locales son la fuente principal. Consulta solo el contexto relevante en
[la ficha central](https://github.com/metalfurius/project-knowledge/blob/main/projects/metalfurius.github.io/README.md)
si tienes acceso; el check funciona sin descargar ese repositorio privado.

## Antes de trabajar

Lee AGENTS.md y los documentos técnicos indicados en [el manifiesto](manifest.json).
Conserva las revisiones, privacidad y criterios más estrictos del producto.
Este proyecto está en mantenimiento: conserva y corrige; una expansión necesita una decisión del propietario.

## Entrega en cada PR

Añade un archivo nuevo en changes/ con schemaVersion 1, id igual al nombre, date YYYY-MM-DD,
impact update o none, summary, documents y evidence. Para update modifica al menos un documento
autorizado en el mismo PR; para none añade reason con una justificación concreta.
No modifiques registros existentes. El PR de sincronización central se genera después del merge.

Ejemplo neutral:

```json
{"schemaVersion":1,"id":"2026-12-24-ejemplo","date":"2026-12-24","impact":"none","summary":"Ajuste sin cambios de contrato técnico.","reason":"No modifica arquitectura, uso, pruebas ni restricciones documentadas.","documents":[],"evidence":[]}
```

Valida con Node 24: `node .knowledge/check.mjs --base <SHA-base-del-PR>`.
Sin --base se comprueba estructura, no se afirma una entrega nueva.
El lanzamiento manual publica knowledge-validation; solo push y PR publican knowledge-impact con base.

## Privacidad

Usa solo contexto técnico neutral, nunca entradas personales, medios, credenciales ni datos de producción.

No se cambian estados automáticamente por actividad. Los proyectos retirados quedan fuera de esta integración.
