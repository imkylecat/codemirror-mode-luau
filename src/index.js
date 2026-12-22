import CodeMirror from "codemirror";

// Token styles follow the conventions of CodeMirror's own modes, mainly javascript.js:
//
//   def         a name where it is declared: locals, parameters, loop variables, functions
//   variable-2  a reference to a local that is in scope
//   variable    any other name, i.e. a global
//   builtin     a global provided by Luau or Roblox, or a member of a standard library
//   property    a table field, whether accessed or declared
//   type        a name inside a type expression
//   atom        true, false, nil
//   string-2    an interpolated string
//   meta        attributes and `...`
//   error       a character that Luau does not allow
//
// Punctuation is left unstyled.

const wordSet = (words) => new Set(words.split(" "));

const ATOMS = wordSet("true false nil");
const RESERVED = wordSet(
    "and break do else elseif end for function if in local not or repeat return then until while",
);
const LIBRARIES = wordSet(
    "bit32 buffer class coroutine debug io math os package string table task types utf8 vector",
);
const BUILTINS = wordSet(
    "_G _VERSION assert collectgarbage error gcinfo getfenv getmetatable ipairs loadstring newproxy " +
        "next pairs pcall print rawequal rawget rawlen rawset require select setfenv setmetatable " +
        "tonumber tostring type typeof unpack warn xpcall " +
        "delay elapsedTime game plugin script shared spawn tick time wait workspace " +
        "Axes BrickColor CFrame Color3 ColorSequence ColorSequenceKeypoint Content DateTime " +
        "DockWidgetPluginGuiInfo Enum Faces Font Instance NumberRange NumberSequence " +
        "NumberSequenceKeypoint OverlapParams Path2DControlPoint PathWaypoint PhysicalProperties " +
        "Random Ray RaycastParams Rect Region3 Region3int16 SharedTable TweenInfo UDim UDim2 " +
        "Vector2 Vector2int16 Vector3 Vector3int16",
);

// Values of `state.expect` that make the next word a name, whatever it is.
const NAMING = wordSet(
    "member libraryMember param for typeName functionName functionPath className field",
);

const IDENTIFIER = /^[a-zA-Z_]\w*/;
const NUMBER =
    /^(?:0[xX][\da-fA-F_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?)/;
const OPERATOR = /^(?:\.\.=?|\/\/=?|[-+*/%^<>=~]=|[-+*/%^<>=~#?&|])/;

// Contexts that hold statements. The module and interpolations are never closed by `end`.
const BLOCKS = wordSet("module interpolation function class if do repeat");
const UNCLOSABLE = wordSet("module interpolation");
const TYPE_BRACKETS = wordSet("type( type[ type{ type<");
const UNINDENTED = wordSet("interpolation for while until ifexpr type<");

const OPENERS = {
    ")": wordSet("( params"),
    "]": wordSet("[ @["),
    "}": wordSet("{"),
};
const TYPE_OPENERS = { ")": "type(", "]": "type[", "}": "type{", ">": "type<" };

// Contexts and name lists are immutable linked lists: CodeMirror snapshots the state with a
// shallow copy, so changing one in place would corrupt the snapshots of earlier lines.

function pushContext(state, type, props) {
    const prev = state.context;
    state.context = {
        type,
        prev,
        depth: prev.depth + (UNINDENTED.has(type) ? 0 : 1),
        vars: null, // names in scope
        pending: null, // names declared by a statement that is still being read
        ...props,
    };
}

function popContext(state) {
    state.context = state.context.prev;
}

function updateContext(state, props) {
    state.context = { ...state.context, ...props };
}

function unwindTo(state, ...types) {
    while (
        !BLOCKS.has(state.context.type) &&
        !types.includes(state.context.type)
    )
        popContext(state);
}

function addNames(list, names) {
    for (; names; names = names.next) list = { name: names.name, next: list };
    return list;
}

function declare(state, name) {
    updateContext(state, { pending: { name, next: state.context.pending } });
}

function declareInParent(state, name) {
    const { prev } = state.context;
    updateContext(state, {
        prev: { ...prev, vars: { name, next: prev.vars } },
    });
}

function commitPending(state) {
    const { vars, pending } = state.context;
    if (pending)
        updateContext(state, { vars: addNames(vars, pending), pending: null });
}

function isInScope(state, name) {
    for (let context = state.context; context; context = context.prev)
        for (let v = context.vars; v; v = v.next)
            if (v.name === name) return true;
    return false;
}

function resolve(state, name) {
    if (isInScope(state, name)) return "variable-2";
    return BUILTINS.has(name) || LIBRARIES.has(name) ? "builtin" : "variable";
}

function beginOperand(state) {
    state.expect = null;
    state.operand = true;
}

function endOperand(state) {
    state.expect = null;
    state.operand = false;
}

function beginCondition(state) {
    state.expect = "condition";
    state.operand = true;
}

// A local only comes into scope after its own statement: in `local x = x`, the second x is
// not the one being declared.
function startStatement(state) {
    unwindTo(state);
    commitPending(state);
    endOperand(state);
}

function tokenString(quote) {
    return function (stream, state) {
        state.tokenize = null;
        let ch;
        while ((ch = stream.next())) {
            if (ch === quote) break;
            if (ch !== "\\") continue;
            const escaped = stream.next();
            // A `\` or `\z` at the end of the line continues the string on the next one.
            if (stream.eol() && (!escaped || escaped === "z"))
                state.tokenize = tokenString(quote);
        }
        return "string";
    };
}

function tokenLongBracket(level, style) {
    const closing = "]" + "=".repeat(level) + "]";
    return function (stream, state) {
        if (stream.skipTo(closing)) {
            stream.match(closing);
            state.tokenize = null;
        } else {
            stream.skipToEnd();
        }
        return style;
    };
}

function startString(stream, state) {
    const opening = stream.match(/^(?:["']|\[(=*)\[)/);
    if (!opening) return false;
    const [quote, level] = opening;
    state.tokenize =
        level === undefined
            ? tokenString(quote)
            : tokenLongBracket(level.length, "string");
    return true;
}

function tokenInterpolatedString(stream, state) {
    while (!stream.eol()) {
        if (stream.match(/^\\(?:u\{[^}]*\}|.)/)) continue;
        const ch = stream.next();
        if (ch === "`") {
            state.tokenize = null;
            endOperand(state);
            break;
        }
        if (ch === "{") {
            state.tokenize = null;
            pushContext(state, "interpolation");
            beginOperand(state);
            break;
        }
    }
    return "string-2";
}

function tokenBase(stream, state) {
    const comment = stream.match(/^--(?:\[(=*)\[)?/);
    if (comment) {
        if (comment[1] === undefined) {
            stream.skipToEnd();
            return "comment";
        }
        state.tokenize = tokenLongBracket(comment[1].length, "comment");
        return state.tokenize(stream, state);
    }

    if (state.type) {
        const style = tokenType(stream, state);
        if (style !== undefined) return style;
        leaveType(state);
    }

    return tokenValue(stream, state);
}

function tokenValue(stream, state) {
    if (stream.match(IDENTIFIER)) return tokenWord(stream, state);

    if (stream.match(NUMBER)) {
        endOperand(state);
        return "number";
    }

    if (startString(stream, state)) {
        endOperand(state);
        return state.tokenize(stream, state);
    }

    if (stream.eat("`")) {
        state.tokenize = tokenInterpolatedString;
        return state.tokenize(stream, state);
    }

    if (stream.match("@[")) {
        pushContext(state, "@[", { operand: state.operand });
        return "meta";
    }

    if (stream.match(/^@\w+/)) return "meta";

    if (stream.match("...")) {
        if (state.expect !== "param") endOperand(state);
        return "meta";
    }

    if (stream.match("::")) {
        state.type = "operand";
        return "operator";
    }

    // Explicit type instantiation: `f<<number>>(1)`.
    if (stream.match("<<")) {
        pushContext(state, "type<", { resume: null });
        pushContext(state, "type<", { resume: "complete" });
        state.type = "operand";
        return "operator";
    }

    if (stream.match(OPERATOR)) return tokenOperator(stream, state);

    return tokenPunctuation(stream.next(), state);
}

function tokenWord(stream, state) {
    const word = stream.current();

    if (ATOMS.has(word)) {
        endOperand(state);
        return "atom";
    }
    if (RESERVED.has(word)) return tokenKeyword(word, state);
    if (state.context.type === "@[") return "meta";
    if (isContextualKeyword(stream, state)) return tokenKeyword(word, state);

    switch (state.expect) {
        case "member":
            endOperand(state);
            return "property";
        case "libraryMember":
            endOperand(state);
            return "builtin";
        case "local":
            declare(state, word);
            state.expect = "localEnd";
            return "def";
        case "param":
        case "for":
            declare(state, word);
            return "def";
        case "typeName":
            state.expect = "typeHead";
            return "type";
        case "functionName":
        case "functionPath":
            return tokenFunctionName(stream, state);
        case "className":
            declareInParent(state, word);
            state.expect = "classHead";
            return "def";
        case "field":
            state.expect = "annotation";
            return "property";
    }

    const { type } = state.context;
    if (type === "{" && state.operand && stream.match(/^\s*=(?!=)/, false)) {
        endOperand(state);
        return "property";
    }

    if (!state.operand && (BLOCKS.has(type) || type === "until"))
        startStatement(state);
    endOperand(state);
    const style = resolve(state, word);
    if (style === "builtin" && LIBRARIES.has(word)) state.expect = "library";
    return style;
}

// These are ordinary names unless their position and the word after them say otherwise.
function isContextualKeyword(stream, state) {
    const { expect, operand } = state;
    const word = stream.current();
    const next = stream.match(/^\s+([a-zA-Z_]\w*)/, false)?.[1];

    // `if const x = f() then`
    if (expect === "condition")
        return word === "const" && next && !RESERVED.has(next);
    // `local class Point`, as opposed to `local class = 1`
    if (expect === "local")
        return (
            (word === "class" && next) || (word === "open" && next === "class")
        );
    if (operand || NAMING.has(expect)) return false;

    switch (word) {
        case "class":
        case "const":
        case "export":
        case "type":
            return next;
        case "open":
            return next === "class";
        case "extends":
            return next && expect === "classHead";
        case "private":
        case "public":
            return next && state.context.type === "class";
        case "continue":
            return next || stream.match(/^\s*(?:$|;|--)/, false);
    }
    return false;
}

function tokenKeyword(word, state) {
    switch (word) {
        case "local":
        case "const":
            // In a condition, the name belongs to the enclosing `if` or `while`.
            if (state.expect !== "condition") startStatement(state);
            state.expect = "local";
            state.operand = false;
            break;

        case "class":
            if (state.expect !== "local") startStatement(state);
            pushContext(state, "class");
            state.expect = "className";
            break;

        case "extends":
            beginOperand(state);
            break;

        case "private":
        case "public":
            startStatement(state);
            state.expect = "field";
            break;

        case "type":
            startStatement(state);
            state.expect = "typeName";
            break;

        case "export":
            startStatement(state);
            state.expect = "export";
            break;

        case "break":
        case "continue":
            startStatement(state);
            break;

        case "open": // always followed by `class`
            break;

        case "return":
            startStatement(state);
            state.operand = true;
            break;

        case "while":
            startStatement(state);
            pushContext(state, "while");
            beginCondition(state);
            break;

        case "function": {
            const isLocal =
                state.expect === "local" || state.expect === "export";
            const isNamed = !state.operand;
            if (isNamed && !isLocal) startStatement(state);
            pushContext(state, "function", { isLocal });
            endOperand(state);
            state.expect = isNamed ? "functionName" : "functionHead";
            break;
        }

        case "if":
            if (state.operand) {
                pushContext(state, "ifexpr");
            } else {
                startStatement(state);
                pushContext(state, "if");
            }
            beginCondition(state);
            break;

        case "then":
            unwindTo(state, "ifexpr");
            commitPending(state);
            endOperand(state);
            state.operand = state.context.type === "ifexpr";
            break;

        case "elseif":
        case "else": {
            unwindTo(state, "ifexpr");
            const { type } = state.context;
            const isExpression = type === "ifexpr";
            if (isExpression || type === "if") popContext(state);
            if (type === "if" || (isExpression && word === "elseif"))
                pushContext(state, type);
            endOperand(state);
            if (word === "elseif") beginCondition(state);
            else state.operand = isExpression;
            break;
        }

        case "for":
            startStatement(state);
            pushContext(state, "for");
            state.expect = "for";
            break;

        case "do":
            unwindTo(state, "for", "while");
            if (!BLOCKS.has(state.context.type)) {
                const { pending } = state.context;
                popContext(state);
                pushContext(state, "do", { vars: pending });
            } else {
                startStatement(state);
                pushContext(state, "do");
            }
            endOperand(state);
            break;

        case "repeat":
            startStatement(state);
            pushContext(state, "repeat");
            break;

        case "until":
            startStatement(state);
            // The condition can still see the locals of the loop body.
            if (state.context.type === "repeat") {
                const { vars } = state.context;
                popContext(state);
                pushContext(state, "until", { vars });
            }
            beginOperand(state);
            break;

        case "end":
            unwindTo(state);
            if (!UNCLOSABLE.has(state.context.type)) popContext(state);
            endOperand(state);
            break;

        default: // and, in, not, or
            beginOperand(state);
    }
    return "keyword";
}

// In `function a.b:c()`, only the last segment is being defined.
function tokenFunctionName(stream, state) {
    const name = stream.current();

    if (stream.match(/^\s*[.:]/, false)) {
        const style =
            state.expect === "functionName" ? resolve(state, name) : "property";
        state.expect = "functionPath";
        return style;
    }

    if (state.context.isLocal) declareInParent(state, name);
    state.expect = "functionHead";
    return "def";
}

function tokenOperator(stream, state) {
    const operator = stream.current();
    const isHead =
        state.expect === "functionHead" || state.expect === "typeHead";

    if (operator === "<" && isHead) {
        pushContext(state, "type<", { resume: null });
        state.type = "operand";
    } else if (operator === "=" && state.expect === "typeHead") {
        endOperand(state);
        state.type = "operand";
    } else {
        beginOperand(state);
    }
    return "operator";
}

function tokenPunctuation(ch, state) {
    switch (ch) {
        case ".":
            if (state.expect === "library") state.expect = "libraryMember";
            else if (state.expect !== "functionPath") state.expect = "member";
            break;

        case ":":
            tokenColon(state);
            break;

        case ",":
            if (state.expect === "localEnd") state.expect = "local";
            else if (state.expect !== "param" && state.expect !== "for")
                beginOperand(state);
            break;

        case ";":
            if (state.context.type === "{") beginOperand(state);
            else startStatement(state);
            break;

        case "(":
            if (
                state.expect === "functionHead" ||
                state.expect === "functionName"
            ) {
                pushContext(state, "params");
                state.expect = "param";
                break;
            }
        // falls through
        case "[":
        case "{":
            pushContext(state, ch);
            beginOperand(state);
            break;

        case ")":
        case "]":
        case "}":
            return closeBracket(ch, state);

        default:
            return "error";
    }
    return null;
}

function tokenColon(state) {
    switch (state.expect) {
        case "localEnd":
        case "param":
        case "for":
            state.type = "operand";
            break;
        case "annotation":
            state.expect = null;
            state.type = "operand";
            break;
        case "functionPath":
            updateContext(state, {
                vars: { name: "self", next: state.context.vars },
            });
            break;
        default:
            state.expect = "member";
    }
}

function closeBracket(ch, state) {
    let context = state.context;
    while (!BLOCKS.has(context.type) && !OPENERS[ch].has(context.type))
        context = context.prev;

    if (context.type === "interpolation" && ch === "}") {
        state.context = context.prev;
        state.tokenize = tokenInterpolatedString;
        return "string-2";
    }
    if (BLOCKS.has(context.type)) return null; // unmatched

    state.context = context.prev;
    endOperand(state);

    if (context.type === "@[") {
        state.operand = context.operand;
        return "meta";
    }
    if (context.type === "params") {
        updateContext(state, {
            vars: addNames(state.context.vars, context.pending),
        });
        state.expect = "annotation";
    } else if (context.resume) {
        state.type = context.resume;
        state.expect = context.expect;
    }
    return null;
}

// `state.type` is "operand" where a type is required and "complete" once there is one. A
// complete type outside brackets ends at the first token that cannot extend it, which is
// reported by returning undefined.
function tokenType(stream, state) {
    const isNested = TYPE_BRACKETS.has(state.context.type);
    const canStart = isNested || state.type !== "complete";

    const word = stream.match(IDENTIFIER, false);
    if (word) {
        if (!canStart || RESERVED.has(word[0])) return undefined;
        stream.match(IDENTIFIER);
        return tokenTypeWord(stream, state);
    }

    if (canStart && startString(stream, state)) {
        state.type = "complete";
        return state.tokenize(stream, state);
    }

    if (stream.match("...")) return "meta";

    if (
        stream.match(/^(?:->|[|&])/) ||
        (state.type === "operand" && stream.eat("~"))
    ) {
        state.type = "operand";
        return "operator";
    }

    if (stream.eat("?")) {
        state.type = "complete";
        return "operator";
    }

    if (stream.match(/^<(?!=)/)) {
        pushContext(state, "type<", { resume: state.type });
        state.type = "operand";
        return "operator";
    }

    if (stream.match(/^\.(?!\.)/)) {
        state.type = "operand";
        return null;
    }

    if (canStart && stream.match(/^[([{]/)) {
        const bracket = stream.current();
        if (state.type === "typeof") {
            pushContext(state, bracket, {
                resume: "complete",
                expect: state.expect,
            });
            state.type = null;
            beginOperand(state);
        } else {
            pushContext(state, "type" + bracket, { resume: "complete" });
            state.type = "operand";
        }
        return null;
    }

    if (!isNested) return undefined;

    if (stream.match(/^[,;:=]/)) {
        state.type = "operand";
        return stream.current() === "=" ? "operator" : null;
    }

    if (TYPE_OPENERS[stream.peek()] === state.context.type) {
        state.type = state.context.resume;
        popContext(state);
        return stream.next() === ">" ? "operator" : null;
    }

    return undefined;
}

function tokenTypeWord(stream, state) {
    const word = stream.current();
    const { type } = state.context;

    if (ATOMS.has(word)) {
        state.type = "complete";
        return "atom";
    }

    if (type === "type{") {
        const isModifier = word === "read" || word === "write";
        if (isModifier && stream.match(/^(?:\s+[a-zA-Z_]|\s*\[)/, false))
            return "keyword";
        if (stream.match(/^\s*:/, false)) return "property";
    }

    // A parameter name in a function type, e.g. `(count: number) -> ()`.
    if (type === "type(" && stream.match(/^\s*:/, false)) return "variable";

    if (word === "typeof" && stream.match(/^\s*\(/, false)) {
        state.type = "typeof";
        return "keyword";
    }

    state.type = "complete";
    return "type";
}

function leaveType(state) {
    while (TYPE_BRACKETS.has(state.context.type)) popContext(state);
    state.type = null;
}

CodeMirror.defineMode("luau", function (config) {
    const indentUnit = config.indentUnit || 4;

    return {
        startState: function (basecol) {
            return {
                basecol: basecol || 0,
                tokenize: null, // tokenizer for a string or comment that spans lines
                context: {
                    type: "module",
                    prev: null,
                    depth: 0,
                    vars: null,
                    pending: null,
                },
                expect: null, // the role of the next name or symbol, where position decides it
                operand: false, // whether the next token has to start an expression
                type: null, // progress through a type expression, see tokenType
            };
        },

        token: function (stream, state) {
            if (state.tokenize) return state.tokenize(stream, state);
            if (stream.eatSpace()) return null;
            return tokenBase(stream, state);
        },

        indent: function (state, textAfter) {
            const closing = /^\s*(?:(?:end|until|else|elseif)\b|\)|\})/.test(
                textAfter,
            );
            const depth = Math.max(state.context.depth - (closing ? 1 : 0), 0);
            return state.basecol + indentUnit * depth;
        },

        electricInput: /^\s*(?:end|until|else|elseif|\})$/,
        lineComment: "--",
        blockCommentStart: "--[[",
        blockCommentEnd: "]]",
    };
});

CodeMirror.defineMIME("text/x-lua", "luau");
CodeMirror.defineMIME("text/x-luau", "luau");
