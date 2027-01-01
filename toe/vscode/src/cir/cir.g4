grammar cir;

// SPICE netlist file (.cir) grammar — minimal.
// A file is an optional title line followed by cards. Each non-empty line is
// classified by its first character:
//   * comment        (* ...)                     — комментарий
//   . directive      (.tran, .ac, .print, .end)   — директива
//   + continuation   (+ ...)                      — продолжение предыдущей строки
//   X element        (R1, C1, V1, D1, Q1, M1, ...) — элемент (карта)

netlist : line* EOF ;

line
    : comment
    | directive
    | continuation
    | element
    ;

comment      : COMMENT ;
directive    : DIRECTIVE ;
continuation : CONTINUATION ;
element      : ELEMENT ;

// * any text to the end of the line
COMMENT : '*' ~[\r\n]* ;

// .name arg arg ...
DIRECTIVE : '.' [A-Za-z] [A-Za-z0-9_]* ~[\r\n]* ;

// + continuation of the previous card
CONTINUATION : '+' ~[\r\n]* ;

// Xname arg arg ... (also used for the title line)
ELEMENT : [A-Za-z] ~[\r\n]* ;

NEWLINE : [\r\n]+ -> skip ;
WS      : [ \t]+ -> skip ;
