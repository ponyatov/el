#ifndef TOE_HPP
#define TOE_HPP

/// @defgroup lib lib
/// @{
#include <stdio.h>
#include <stdlib.h>
#include <assert.h>
#include <string>
/// @}

/// @defgroup main main
/// @{
extern int main(int argc, char* argv[]);
extern void arg(int argc, char* argv);
/// @}

/// @defgroup object object
/// @{
class Object {
  public:
    virtual ~Object() {}
};

class Number : public Object {};

class Int : public Number {
  public:
    Int(const std::string& s);
    Int(int v);
    int value;
};
/// @}

/// @defgroup syntax syntax
/// @{
extern int yylex();
extern int yylineno;
extern char* yytext;
extern char* yyfile;
extern FILE* yyin;
extern int yyparse();
extern void yyerror(const char*);
#include "toe.yacc.hpp"
/// @}

#endif  // TOE_HPP
