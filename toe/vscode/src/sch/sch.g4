grammar sch;

// Qucs-S schematic file (.sch) grammar.
// сгенерировано из модели m2m/qucs/sch.m.
//
// Ось Y направлена вниз (axes.Y = top-down), единица координат mil/10.
// Файл — это строка-заголовок и последовательность именованных секций:
//   <Qucs Schematic ВЕРСИЯ>
//   <Properties>  ... </Properties>
//   <Symbol>      ... </Symbol>
//   <Components>  ... </Components>
//   <Wires>       ... </Wires>
//   <Diagrams>    ... </Diagrams>
//   <Paintings>   ... </Paintings>

schematic : header section* EOF ;

// заголовок файла — первая строка вида "<Qucs Schematic ВЕРСИЯ>"
header : HEADER ;

section
    : properties
    | symbol
    | components
    | wires
    | diagrams
    | paintings
    ;

// <Properties> ... </Properties> — свойства документа схемы
// (View, Grid, DataSet, DataDisplay, OpenDisplay, Script, RunScript,
//  showFrame, FrameText0..3)
properties : OPEN_PROPERTIES property* CLOSE_PROPERTIES ;

// строка свойства <Имя=значение>
property : PROPERTY ;

// <Symbol> ... </Symbol> — графический символ схемы (подсхема)
// задаётся, когда схема используется как компонент
symbol : OPEN_SYMBOL symbolEntry* CLOSE_SYMBOL ;

symbolEntry
    : SYM_ID       // <.ID x y refdes>
    | SYM_PORT     // <.PortSym x y n угол видимость>
    | SYM_LINE     // <Line x1 y1 x2 y2 #RRGGBB [lw] [ls]>
    | SYM_PRIM     // <EArc|Rectangle|Ellipse|Text ...>
    | COMPONENT    // прочие строки-элементы символа
    | SECTION_LINE // резерв: любая другая строка
    ;

// <Components> ... </Components> — компоненты схемы
components : OPEN_COMPONENTS component* CLOSE_COMPONENTS ;

// строка компонента <Тип Имя актив x y dx dy mirror rotate ...>
component : COMPONENT ;

// <Wires> ... </Wires> — проводники (электрические соединения)
wires : OPEN_WIRES wire* CLOSE_WIRES ;

// строка проводника <x1 y1 x2 y2 "метка" ...>
wire : WIRE ;

// <Diagrams> ... </Diagrams> — графики/диаграммы результатов моделирования
diagrams : OPEN_DIAGRAMS entry* CLOSE_DIAGRAMS ;

// <Paintings> ... </Paintings> — графические элементы оформления чертежа
paintings : OPEN_PAINTINGS entry* CLOSE_PAINTINGS ;

// произвольная строка-элемент секции Diagrams / Paintings
entry : COMPONENT | SECTION_LINE ;

// ---------------------------------------------------------------------------
// ЛЕКСЕР
// ---------------------------------------------------------------------------

// заголовок: <Qucs Schematic 26.2.0>
HEADER : '<Qucs Schematic ' [0-9]+ ('.' [0-9]+)* '>' ;

// открывающие теги секций
OPEN_PROPERTIES : '<Properties>' ;
OPEN_SYMBOL     : '<Symbol>' ;
OPEN_COMPONENTS : '<Components>' ;
OPEN_WIRES      : '<Wires>' ;
OPEN_DIAGRAMS   : '<Diagrams>' ;
OPEN_PAINTINGS  : '<Paintings>' ;

// закрывающие теги секций
CLOSE_PROPERTIES : '</Properties>' ;
CLOSE_SYMBOL     : '</Symbol>' ;
CLOSE_COMPONENTS : '</Components>' ;
CLOSE_WIRES      : '</Wires>' ;
CLOSE_DIAGRAMS   : '</Diagrams>' ;
CLOSE_PAINTINGS  : '</Paintings>' ;

// свойство <Имя=значение> (View, Grid, DataSet, FrameText0, ...)
PROPERTY : '<' [A-Za-z] [A-Za-z0-9_]* '=' ~[<>\r\n]* '>' ;

// компонент <Тип Имя ...>: тип, затем позиционное обозначение (RefDes)
// или '*' для безымянных компонентов (например, GND)
COMPONENT : '<' [A-Za-z] [A-Za-z0-9_]* ' ' ('*' | [A-Za-z] [A-Za-z0-9_]*) ~[<>\r\n]* '>' ;

// проводник <x1 y1 x2 y2 "метка" ...> — начинается с координаты
WIRE : '<' '-'? [0-9] ~[<>\r\n]* '>' ;

// <.ID x y refdes> — точка привязки символа
SYM_ID : '<.ID' ~[<>\r\n]* '>' ;

// <.PortSym x y n угол видимость> — вывод (порт) символа
SYM_PORT : '<.PortSym' ~[<>\r\n]* '>' ;

// <Line x1 y1 x2 y2 #RRGGBB [lw] [ls]> — отрезок линии символа
SYM_LINE : '<Line' ~[<>\r\n]* '>' ;

// <EArc|Rectangle|Ellipse|Text ...> — графические примитивы символа
SYM_PRIM : '<' ('EArc' | 'Rectangle' | 'Ellipse' | 'Text') ~[<>\r\n]* '>' ;

// резервная строка-элемент (в т.ч. содержимое Diagrams/Paintings)
SECTION_LINE : '<' ~[<>\r\n]+ '>' ;

WS : [ \t\r\n]+ -> skip ;
