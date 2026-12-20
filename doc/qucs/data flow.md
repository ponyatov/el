# data flow

```mermaid
flowchart LR
    sym[".sym\nсимвол схемы"] --> symbol
    model[".model\nSPICE-модель"] --> spice
    subgraph lib[".lib\nбиблиотека"]
        direction TB
        subgraph component["<Component>\nкомпонент"]
            direction LR
            symbol["<Symbol>\nсимвол"]
            spice["<Spice>\nмодель"]
        end
    end
    subgraph sch[".sch\nсхема"]
	    subgraph topo[" "]
        direction TB
        subgraph Components
        end
        subgraph Wires
        end
        end
    end
    lib --> Components["<Components>"]
    sch -->|моделирование| cir[".cir\nSPICE-задание"]
    cir -->|визуализация\nрезультатов\nмоделирования| sch
    topo --> netlist[".netlist\nKiCAD"] -->|список\nи соединения\nкомпонентов| pcb[".pcb\nпечатная плата"]
    pcb --> bom[".bom\nсписок компонентов\n"]
    subgraph gerber[".gerber\nфотошаблоны"]
    end
    pcb --> gerber
    pcb --> drill[".drill\nсверловка"]
    pcb --> place[".place\n.glue\nданные\nавторасстановки"]
```
