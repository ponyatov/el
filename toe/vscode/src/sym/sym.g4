grammar sym;

// Qucs-S symbol file (.sym) grammar
// сгенерировано из модели m2m/qucs/sym.m.

symbol : header section EOF ;

header : HEADER ;

// секция <Symbol> ... </Symbol>
section : OPEN_SYMBOL id line* CLOSE_SYMBOL ;

// <.ID x y refdes> — точка привязки символа
id : ID_OPEN x=int y=int refdes GT ;

// <Line x1 y1 x2 y2 #RRGGBB [lw] [ls]> — отрезок линии
// x1 y1 x2 y2 — координаты концов,
// color — цвет, lw — толщина, ls — стиль линии
line : LINE_OPEN x1=int y1=int x2=int y2=int color lw=int? ls=int? GT ;

// целое число (координата, толщина, стиль)
int : INT ;

// цвет линии вида #RRGGBB
color : COLOR ;

// позиционное обозначение (RefDes): SUB, R1, C2, ...
refdes : REFDES ;

// заголовок: <Qucs Schematic 26.2.0>
HEADER : '<Qucs Schematic ' [0-9]+ ('.' [0-9]+)* '>' ;

OPEN_SYMBOL  : '<Symbol>' ;
CLOSE_SYMBOL : '</Symbol>' ;

// начало элемента <.ID
ID_OPEN : '<.ID' ;

// начало элемента <Line
LINE_OPEN : '<Line' ;

// закрывающая угловая скобка >
GT : '>' ;

// цвет #RRGGBB
COLOR : '#' [0-9A-Fa-f] [0-9A-Fa-f] [0-9A-Fa-f] [0-9A-Fa-f] [0-9A-Fa-f] [0-9A-Fa-f] ;

// позиционное обозначение: заглавная буква и далее буквы/цифры
REFDES : [A-Z][A-Z0-9]* ;

// целое число (возможно со знаком)
INT : '-'? [0-9]+ ;

WS : [ \t\r\n]+ -> skip ;
