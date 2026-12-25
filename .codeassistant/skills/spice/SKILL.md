---
name: spice
description: SPICE-моделирование электронных схем — движки (ng-spice, Xyce, SpiceOpus, Qucsator), текстовые нетлисты и модели компонентов. Использовать при работе с .cir/.netlist, SPICE-моделями (.model, .lib, .Def) и пакетным моделированием.
---

# SPICE

Программа схемотехнического моделирования, работает в пакетном режиме:
текстовые входные файлы (нетлисты) и текстовые выходные файлы с результатами.
Графическая оболочка нужна для ввода схем и отображения результатов, но
профессионалы работают напрямую через файлы и текстовый редактор/IDE
([`VSCode`](doc/ide/VSCode.md:1), [`Vim`](doc/ide/Vim.md:1), [`Emacs`](doc/ide/Emacs.md:1)).
Текстовые форматы ввода/вывода удобны для автоматизации скриптами на
[`Maxima`](doc/maxima/Maxima.md:1), [`Python`](src:1) или [`C++`](doc/cpp/C++.md:1).

## Движки

- [`ng-spice`](doc/spice/ng-spice.md:1) — GNU SPICE, преемник Berkeley 3f5 + XSPICE + Cider; нет своего GUI
- [`Xyce`](doc/spice/Xyce.md:1) — параллельный симулятор Sandia
- [`SpiceOpus`](doc/spice/SpiceOpus.md:1)
- [`Qucsator`](doc/spice/Qucsator.md:1) — ядро Qucs для RF/СВЧ (S-параметры, гармонический баланс)

## Графические оболочки

- [`Qucs`](doc/qucs/Qucs.md:1) — Qucs-S (графический фронтенд к движкам)
- [`KiCAD`](doc/pcb/KiCAD.md:1) — EDA
- TINA

## Модели компонентов

SPICE-модели биполярных транзисторов в [`doc/spice/bipolar/`](doc/spice/bipolar:1)
(2N2222, BC337, КТ315 и др.). Модель компонента в библиотеке Qucs описывается
блоком `.Def: ... .Def:End` внутри `<Model>` (см. [`GOST.lib`](qucs/lib/library/GOST.lib:1)).

## Интеграция

Схема (`.sch`) → нетлист (`.cir`) → моделирование → визуализация результатов.
Полный поток данных: [`doc/qucs/data flow.md`](doc/qucs/data%20flow.md:1).
