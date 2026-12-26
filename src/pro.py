# generated @.codeassistant/skills/kicad/grammar/kicad_pro.grammar
#
# Парсер файла проекта KiCAD .kicad_pro.
#
# Формат .kicad_pro — это JSON (см. шапку схемы: `kicad_pro: inherit json`),
# поэтому разбор выполняет Lark по встроенной грамматике JSON (JSON_GRAMMAR),
# а структура полей и значения по умолчанию берутся из файла-схемы
# `.codeassistant/skills/kicad/grammar/kicad_pro.grammar` (SCHEMA_GRAMMAR).
#
#   >>> pro = KicadPro.load('pcb/sample/sample.kicad_pro')
#   >>> pro.meta.version
#   3
#   >>> pro.dump()['meta']['filename']
#   'sample.kicad_pro'
#
# Требуется: lark (apt: python3-lark)

import json
import re
import sys
from pathlib import Path

import lark

# --------------------------------------------------------------------------- #
# грамматика JSON (формат .kicad_pro)                                          #
# --------------------------------------------------------------------------- #

JSON_GRAMMAR = r"""
?start: value
?value: object
      | array
      | string
      | number
      | "true"  -> true
      | "false" -> false
      | "null"  -> null
object: "{" "}" | "{" pair ("," pair)* "}"
pair: string ":" value
array: "[" "]" | "[" value ("," value)* "]"
string: ESCAPED_STRING
number: SIGNED_NUMBER
%import common.ESCAPED_STRING
%import common.SIGNED_NUMBER
%import common.WS
%ignore WS
"""

parser = lark.Lark(JSON_GRAMMAR, parser="lalr")


class JsonTransformer(lark.Transformer):
    """Преобразует дерево разбора JSON в обычные Python-объекты."""

    def string(self, tok):
        # ESCAPED_STRING включает кавычки — декодируем через json
        return json.loads(str(tok[0]))

    def number(self, tok):
        raw = str(tok[0])
        return int(raw) if re.fullmatch(r"-?\d+", raw) else float(raw)

    def true(self, _):
        return True

    def false(self, _):
        return False

    def null(self, _):
        return None

    def pair(self, kv):
        return (kv[0], kv[1])

    def object(self, items):
        return dict(items)

    def array(self, items):
        return list(items)

    def start(self, items):
        return items[0]


# --------------------------------------------------------------------------- #
# грамматика схемы .grammar (описание структуры формата)                       #
# --------------------------------------------------------------------------- #

SCHEMA_GRAMMAR = r"""
start: header* body

header: CNAME ":" HEADER_VALUE
HEADER_VALUE: /[^\n{}]+/

body: "{" field* "}"

field: FIELD_NAME ":" value

?value: OPTION core? eq_default?   -> optional_value
      | core eq_default?           -> plain_value

?core: object | array | typed

object: "{" field* "}"
array: "[" field* "]"
typed: TYPE array_suffix?
array_suffix: "[" "]"
eq_default: "=" DEFAULT

FIELD_NAME: /[A-Za-z0-9_]+/ | /<[A-Za-z0-9_]+>/
TYPE: /[A-Za-z_][A-Za-z0-9_]*(\([^)]*\))?/
OPTION: "option"
DEFAULT: /[^\n\/}{}\]]+/

%import common.CNAME
%import common.WS
%ignore WS
%ignore /\/\/[^\n]*/
"""

schema_parser = lark.Lark(SCHEMA_GRAMMAR, parser="earley")

_MISSING = object()  # признак "значение по умолчанию не задано"


class Spec:
    """Описание одного поля схемы .kicad_pro."""

    __slots__ = ("name", "optional", "kind", "type", "default", "children", "elem")

    def __init__(self, name, optional=False, kind="scalar", type=None,
                 default=_MISSING, children=None, elem=None):
        self.name = name
        self.optional = optional
        self.kind = kind            # scalar | object | array
        self.type = type            # имя типа для scalar (string/int/bool/...)
        self.default = default      # значение по умолчанию или _MISSING
        self.children = children    # список Spec для object
        self.elem = elem            # имя типа элемента для array

    def __repr__(self):
        return f"Spec({self.name!r}, kind={self.kind!r}, type={self.type!r})"


def _parse_default(text):
    """Разбирает текстовый литерал значения по умолчанию в Python-значение."""
    if text is None:
        return _MISSING
    text = text.strip()
    if text == "":
        return _MISSING
    if text == '""':
        return ""
    if text == "null":
        return None
    if text == "true":
        return True
    if text == "false":
        return False
    if re.fullmatch(r"-?\d+", text):
        return int(text)
    if re.fullmatch(r"-?\d+\.\d+", text):
        return float(text)
    if "|" in text:                     # выбор варианта: 0|4 -> 0
        return _parse_default(text.split("|", 1)[0])
    return text


class SchemaTransformer(lark.Transformer):
    """Собирает дерево Spec из разобранного файла .grammar."""

    def header(self, items):
        return ("header", str(items[0]), str(items[1]).strip())

    def start(self, items):
        # items: [('header', ...), ..., Spec(body)]
        for it in reversed(items):
            if isinstance(it, Spec):
                return it
        return Spec("$", kind="object", children=[])

    def body(self, items):
        return Spec("$", kind="object", children=list(items))

    def object(self, items):
        return ("object", list(items))

    def array(self, items):
        return ("array", list(items))

    def typed(self, items):
        return ("typed", str(items[0]), len(items) > 1)

    def array_suffix(self, items):
        return True

    def eq_default(self, items):
        return ("default", str(items[0]).strip())

    def _collect(self, items):
        core = None
        default = None
        for it in items:
            if isinstance(it, lark.Token) and it.type == "OPTION":
                continue
            if isinstance(it, tuple):
                if it and it[0] == "default":
                    default = it[1]
                elif it and it[0] in ("object", "array", "typed"):
                    core = it
        return core, default

    def optional_value(self, items):
        core, default = self._collect(items)
        return {"optional": True, "core": core, "default": default}

    def plain_value(self, items):
        core, default = self._collect(items)
        return {"optional": False, "core": core, "default": default}

    def field(self, items):
        name = str(items[0])
        desc = items[1]
        core = desc["core"]
        kind, type_, children, elem = "scalar", None, None, None
        if core is None:
            pass
        elif core[0] == "object":
            kind, children = "object", core[1]
        elif core[0] == "array":
            if core[1]:                     # [ поля ] — группировка в объект
                kind, children = "object", core[1]
            else:
                kind = "array"
        elif core[0] == "typed":
            _, tname, is_array = core
            if is_array:
                kind, elem = "array", tname
            else:
                type_ = tname
        return Spec(name,
                    optional=desc["optional"],
                    kind=kind,
                    type=type_,
                    default=_parse_default(desc["default"]),
                    children=children,
                    elem=elem)


# --------------------------------------------------------------------------- #
# объектная модель: по одному специфичному классу на каждый тип узла           #
# --------------------------------------------------------------------------- #

def _plain(obj):
    """Рекурсивно превращает узел в обычные dict/list."""
    if isinstance(obj, dict):
        return {k: _plain(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_plain(v) for v in obj]
    return obj


def _camel(name):
    """`design_settings` -> `DesignSettings` (имя класса для узла)."""
    parts = [p for p in re.split(r"[^0-9A-Za-z]+", name) if p]
    return "".join(p[:1].upper() + p[1:] for p in parts) or "Node"


class Node(dict):
    """Базовый узел: словарь с доступом к полям через атрибуты (node.meta.version)."""

    _spec = None            # Spec этого типа узла (заполняется генератором)

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        try:
            return self[name]
        except KeyError as exc:
            raise AttributeError(name) from exc

    def __setattr__(self, name, value):
        self[name] = value

    def __delattr__(self, name):
        try:
            del self[name]
        except KeyError as exc:
            raise AttributeError(name) from exc

    def to_dict(self):
        return _plain(self)


# реестры сгенерированных классов
_OBJECT_CLASSES = {}        # id(Spec) -> класс узла
_ELEM_CLASSES = {}          # имя типа элемента массива -> класс


def _unique(name, used):
    if name not in used:
        return name
    i = 2
    while f"{name}{i}" in used:
        i += 1
    return f"{name}{i}"


def _make_elem_class(elem):
    """Класс для элемента типизированного массива (`net_class[]` и т.п.)."""
    if elem not in _ELEM_CLASSES:
        _ELEM_CLASSES[elem] = type(_camel(elem), (Node,),
                                   {"__doc__": f"Элемент массива `{elem}[]`"})
    return _ELEM_CLASSES[elem]


def _make_object_class(spec, used, parent):
    """Рекурсивно создаёт по классу на каждый объектный узел схемы."""
    base = _camel(spec.name)
    name = base if base not in used else _camel(parent) + base
    name = _unique(name, used)
    used.add(name)
    cls = type(name, (Node,), {"__doc__": f"Узел `{spec.name}` (.kicad_pro)"})
    cls._spec = spec
    _OBJECT_CLASSES[id(spec)] = cls
    for f in spec.children or []:
        if f.kind == "object":
            _make_object_class(f, used, spec.name)
        elif f.kind == "array" and f.elem:
            _make_elem_class(f.elem)
    return cls


def build_model_classes(spec, root_cls):
    """Строит по схеме набор классов: корень — root_cls, остальные генерируются."""
    _OBJECT_CLASSES.clear()
    _ELEM_CLASSES.clear()
    used = {root_cls.__name__}
    root_cls._spec = spec
    _OBJECT_CLASSES[id(spec)] = root_cls
    for f in spec.children or []:
        if f.kind == "object":
            _make_object_class(f, used, spec.name)
        elif f.kind == "array" and f.elem:
            _make_elem_class(f.elem)
    return root_cls


def _find_field(spec, name):
    for f in spec.children or []:
        if f.name == name:
            return f
    return None


def to_node(obj):
    """Общий узел для данных, отсутствующих в схеме."""
    if isinstance(obj, dict):
        return Node({k: to_node(v) for k, v in obj.items()})
    if isinstance(obj, list):
        return [to_node(v) for v in obj]
    return obj


def build(spec, value):
    """Создаёт объектную модель: каждому узлу схемы — свой класс."""
    if spec is None:
        return to_node(value)
    if spec.kind == "object" and isinstance(value, dict):
        cls = _OBJECT_CLASSES.get(id(spec), Node)
        node = cls()
        for k, v in value.items():
            child = _find_field(spec, k)
            node[k] = build(child, v) if child is not None else to_node(v)
        return node
    if spec.kind == "array" and isinstance(value, list):
        elem_cls = _ELEM_CLASSES.get(spec.elem) if spec.elem else None
        out = []
        for v in value:
            if elem_cls is not None and isinstance(v, dict):
                out.append(elem_cls({k: to_node(x) for k, x in v.items()}))
            else:
                out.append(to_node(v))
        return out
    return value


# --------------------------------------------------------------------------- #
# схема проекта (дефолты из .grammar)                                          #
# --------------------------------------------------------------------------- #

ROOT = Path(__file__).resolve().parents[1]
SCHEMA_PATH = ROOT / ".codeassistant/skills/kicad/grammar/kicad_pro.grammar"


def load_schema(path=SCHEMA_PATH):
    """Читает и разбирает файл-схему .grammar -> Spec."""
    text = Path(path).read_text(encoding="utf-8")
    tree = schema_parser.parse(text)
    return SchemaTransformer().transform(tree)


def apply_defaults(node, spec):
    """Дополняет объект значениями по умолчанию из схемы (рекурсивно)."""
    for f in spec.children or []:
        if f.name in node:
            value = node[f.name]
            if f.kind == "object" and isinstance(value, dict):
                apply_defaults(value, f)
        elif f.optional:
            continue
        elif f.default is not _MISSING:
            node[f.name] = _plain(f.default) if isinstance(f.default, (dict, list)) else f.default
        elif f.kind == "object":
            node[f.name] = _OBJECT_CLASSES.get(id(f), Node)()
        elif f.kind == "array":
            node[f.name] = []


# --------------------------------------------------------------------------- #
# модель проекта                                                               #
# --------------------------------------------------------------------------- #

class KicadPro(Node):
    """Проект KiCAD (.kicad_pro): типизированная модель + load/save/dump."""

    @classmethod
    def loads(cls, text, filename=None):
        data = JsonTransformer().transform(parser.parse(text))
        try:
            spec = load_schema()
        except (OSError, lark.LarkError):
            spec = None                 # схема — необязательный источник дефолтов
        if spec is not None:
            build_model_classes(spec, cls)
            node = build(spec, data)
            apply_defaults(node, spec)
        else:
            node = to_node(data)
        if filename is not None:
            node.setdefault("meta", Node())
            node.meta.setdefault("filename", Path(filename).name)
        return node

    @classmethod
    def load(cls, filename):
        return cls.loads(Path(filename).read_text(encoding="utf-8"),
                         filename=filename)

    def dump(self):
        """Возвращает данные проекта как обычный dict."""
        return self.to_dict()

    def dumps(self, indent=2):
        """Сериализует проект в текст JSON (формат KiCAD)."""
        return json.dumps(self.to_dict(), indent=indent, ensure_ascii=False) + "\n"

    def save(self, filename=None):
        """Сохраняет проект обратно в .kicad_pro (JSON, отступ 2 пробела)."""
        if filename is None:
            filename = self.get("meta", {}).get("filename", "project.kicad_pro")
        Path(filename).write_text(self.dumps(), encoding="utf-8")
        return filename


# --------------------------------------------------------------------------- #
# CLI                                                                          #
# --------------------------------------------------------------------------- #

def dump(filename):
    """Печатает объектную модель проекта из файла .kicad_pro."""
    assert re.match(r".+\.kicad_pro$", filename), filename
    print(KicadPro.load(filename).dumps())


if __name__ == "__main__":
    dump(sys.argv[1])
