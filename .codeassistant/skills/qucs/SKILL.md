---
name: qucs
description: Работа с данными Qucs-S. Использовать при создании/правке схем (.sch), библиотек компонентов (.lib), символов (.sym).
---

# Qucs-S

version: 26.2.0

Графический фронтенд к SPICE: ввод схем и визуализация результатов.

## apt

```
qucs-s ngspice octave
```

## Файловая структура

- `qucs/lib/` — библиотеки (`library/*.lib`) и символы (`symbols/*.sym`)
- `qucs/toe/` — проекты и лабораторные работы по теме Электротехника (`.sch`)
- `qucs/qucs_s.conf`](qucs/qucs_s.conf:1) — конфигурация

## Форматы

- `.sch` — XML-схема: `<Components>`, `<Wires>`, `<Diagrams>`, `<Properties>`
- `.lib` — библиотека: `<Component>` c `<Symbol>` (`.ID`, `.PortSym`, `Line`, `EArc`) и `<Model>` (`.Def: ... .Def:End`)
- `.sym` — отдельный символ

## Библиотеки

- [УГО по ГОСТ 2.728-74 и др.](GOST.lib)
