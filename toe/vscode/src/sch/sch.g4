grammar sch;

// Qucs-S schematic file (.sch) grammar.
// A file is a header line followed by named sections:
//   <Qucs Schematic VERSION>
//   <Properties>  ... </Properties>
//   <Symbol>      ... </Symbol>
//   <Components>  ... </Components>
//   <Wires>       ... </Wires>
//   <Diagrams>    ... </Diagrams>
//   <Paintings>   ... </Paintings>

schematic : header section* EOF ;

header : HEADER ;

section
    : sectionOpen entry* sectionClose
    ;

sectionOpen
    : OPEN_PROPERTIES
    | OPEN_SYMBOL
    | OPEN_COMPONENTS
    | OPEN_WIRES
    | OPEN_DIAGRAMS
    | OPEN_PAINTINGS
    ;

sectionClose
    : CLOSE_PROPERTIES
    | CLOSE_SYMBOL
    | CLOSE_COMPONENTS
    | CLOSE_WIRES
    | CLOSE_DIAGRAMS
    | CLOSE_PAINTINGS
    ;

// any single entry line inside a section: <...>
entry : LINE ;

// header: <Qucs Schematic 26.2.0>
HEADER : '<Qucs Schematic ' [0-9]+ ('.' [0-9]+)* '>' ;

OPEN_PROPERTIES : '<Properties>' ;
OPEN_SYMBOL     : '<Symbol>' ;
OPEN_COMPONENTS : '<Components>' ;
OPEN_WIRES      : '<Wires>' ;
OPEN_DIAGRAMS   : '<Diagrams>' ;
OPEN_PAINTINGS  : '<Paintings>' ;

CLOSE_PROPERTIES : '</Properties>' ;
CLOSE_SYMBOL     : '</Symbol>' ;
CLOSE_COMPONENTS : '</Components>' ;
CLOSE_WIRES      : '</Wires>' ;
CLOSE_DIAGRAMS   : '</Diagrams>' ;
CLOSE_PAINTINGS  : '</Paintings>' ;

// any other tagged line
LINE : '<' ~[<>]* '>' ;

WS : [ \t\r\n]+ -> skip ;
