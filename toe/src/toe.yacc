%{
    #include "toe.hpp"
%}

%defines
%union {
    Object* o;
}

%type <o> syntax
%token <o> INT

%%

syntax:
      /* empty */ { $$ = nullptr; }
    | syntax INT  { $$ = $2; }
