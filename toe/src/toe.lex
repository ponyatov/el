%{
    #include "toe.hpp"
%}

%option noyywrap yylineno

%x COMMENT

sign [+\-]
bin  [01]
oct  [0-7]
dec  [0-9]
hex  [0-9a-fA-F]

%%
"//".*          {}                  /* line comment */
"/*"            { BEGIN(COMMENT); } /* block comment: start */
<COMMENT>"*/"   { BEGIN(INITIAL); } /* block comment: end */
<COMMENT>\n     {}                  /* block comment: keep yylineno */
<COMMENT>.      {}                  /* block comment: skip body */

[ \t\r\n]+      {}                  /* drop spaces */

{sign}?0[xX]{hex}+  { yylval.o = new Int(yytext); return INT; } /* hex */
{sign}?0[bB]{bin}+  { yylval.o = new Int(yytext); return INT; } /* bin */
{sign}?0[oO]{oct}+  { yylval.o = new Int(yytext); return INT; } /* oct */
{sign}?{dec}+       { yylval.o = new Int(yytext); return INT; } /* dec */

.               yyerror("");        /* any undetected char */
