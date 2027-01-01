parser grammar schParser;

// Qucs-S schematic file (.sch) parser.
// сгенерировано из модели m2m/qucs/sch.m (.codeassistant/skills/el/qucs/sch.m).
//
// Модель (sch.m):
//   axes.Y = top-down              -> ось Y направлена вниз (экранная СК)
//   coord:unit.geometric = mil/10  -> единица координат mil/10 (10 mil = 0.254 mm)
//
// Лексер: schLexer.g4 (режимы COMPONENTS_MODE и WIRES_MODE разбирают строки
// компонентов и проводников на отдельные поля, чтобы атрибуты и поля были
// доступны в дереве разбора).

options { tokenVocab=schLexer; }

schematic : header section* EOF ;

// заголовок файла — первая строка вида "<Qucs Schematic ВЕРСИЯ>"
header : HEADER ;

// любая из именованных секций документа
section
    : properties
    | symbol
    | components
    | wires
    | diagrams
    | paintings
    ;

// <Properties> ... </Properties> — свойства документа схемы.
properties : OPEN_PROPERTIES propertyItem* CLOSE_PROPERTIES ;

// элемент секции свойств: структурированные View/Grid или прочее свойство
propertyItem
    : view
    | grid
    | property
    ;

// <View=x1,y1,x2,y2,zoom,scrollx,scrolly> — видимая область окна схемы
// разбирается на поля: границы области, zoom и смещение прокрутки
view
    : VIEW_OPEN x1=FIELDS_NUMBER COMMA y1=FIELDS_NUMBER COMMA x2=FIELDS_NUMBER
      COMMA y2=FIELDS_NUMBER COMMA zoom=FIELDS_NUMBER COMMA scrollx=FIELDS_NUMBER
      COMMA scrolly=FIELDS_NUMBER FIELDS_GT
    ;

// <Grid=stepx,stepy,show> — сетка, разбирается на поля:
// шаг по X, шаг по Y и признак отображения
grid
    : GRID_OPEN stepx=FIELDS_NUMBER COMMA stepy=FIELDS_NUMBER COMMA show=FIELDS_NUMBER FIELDS_GT
    ;

// строка свойства <Имя=значение>
property : PROPERTY ;

// <Symbol> ... </Symbol> — графический символ схемы (подсхема).
symbol : OPEN_SYMBOL symbolEntry* CLOSE_SYMBOL ;

symbolEntry
    : SYM_ID       // <.ID x y refdes> — точка привязки символа
    | SYM_PORT     // <.PortSym x y n угол видимость> — вывод (порт) символа
    | SYM_LINE     // <Line x1 y1 x2 y2 #RRGGBB [lw] [ls]> — отрезок линии
    | SYM_PRIM     // <EArc|Rectangle|Ellipse|Text ...> — графические примитивы
    | SYM_OTHER    // резерв: любая другая строка символа
    ;

// <Components> ... </Components> — компоненты схемы.
components : OPEN_COMPONENTS component* CLOSE_COMPONENTS ;

// строка компонента <Тип Имя актив x y dx dy mirror rotate атрибуты...>
// разбирается на отдельные поля и атрибуты:
//   type   — буквенный идентификатор типа (R, C, L, Vdc, GND, ...)
//   refdes — позиционное обозначение (RefDes) или '*' (безымянные, GND)
//   active — участие в моделировании (0|1)
//   x, y   — позиция вставки
//   dx, dy — смещение текста RefDes и атрибутов
//   mirror — зеркальное отражение (0|1)
//   rotate — угол поворота
//   attr*  — атрибуты {value:string, visible:bool} (напр. "1 kOhm" 1)
component
    : LT type refdes active x y dx dy mirror rotate attr* GT
    ;

// тип компонента
type : IDENT ;

// позиционное обозначение (RefDes) или '*' для безымянных компонентов
refdes : IDENT | STAR ;

// участие в моделировании (0|1)
active : INT ;

// позиция вставки
x : INT ;
y : INT ;

// смещение текста RefDes и атрибутов
dx : INT ;
dy : INT ;

// зеркальное отражение (0|1)
mirror : INT ;

// угол поворота
rotate : INT ;

// атрибут компонента: значение (в кавычках) и признак видимости (0|1)
attr : STRING visible ;

// признак видимости атрибута (0|1)
visible : INT ;

// <Wires> ... </Wires> — проводники (электрические соединения).
wires : OPEN_WIRES wire* CLOSE_WIRES ;

// строка проводника разбирается на поля (модель sch.m:
// Wires[ <x1 y1 x2 y2 label labelx labely shift start_voltage
//           (color line_width)?> ]):
//   x1,y1,x2,y2   — координаты концов (coord);
//   label         — метка цепи (string);
//   labelx,labely — координаты отрисовки метки (coord);
//   shift         — расстояние точки привязки метки вдоль линии (coord);
//   start_voltage — начальное напряжение (string<number>);
//   color,line_width — необязательные цвет (0|#RGB) и толщина линии (int)
wire
    : WLT x1=WINT y1=WINT x2=WINT y2=WINT label=WSTRING
      labelx=WINT labely=WINT shift=WINT start_voltage=WSTRING
      color? line_width? WGT
    ;

// цвет проводника: 0 (цвет по умолчанию) или #RGB
color : WINT | WCOLOR ;

// толщина линии проводника (задаётся только вместе с цветом);
// единица = mil/10 (как и coord), поэтому line_width=2 значит 20 mil
line_width : WINT ;

// <Diagrams> ... </Diagrams> — графики/диаграммы результатов моделирования.
diagrams : OPEN_DIAGRAMS entry* CLOSE_DIAGRAMS ;

// <Paintings> ... </Paintings> — графические элементы оформления чертежа.
paintings : OPEN_PAINTINGS entry* CLOSE_PAINTINGS ;

// произвольная строка-элемент секции Diagrams / Paintings
entry : SECTION_LINE ;
