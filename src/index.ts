import CodeMirror, { type StringStream } from "codemirror";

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

type Style =
    | "atom"
    | "builtin"
    | "comment"
    | "def"
    | "error"
    | "keyword"
    | "meta"
    | "number"
    | "operator"
    | "property"
    | "string"
    | "string-2"
    | "type"
    | "variable"
    | "variable-2"
    | null;

type Block =
    | "module"
    | "interpolation"
    | "function"
    | "class"
    | "if"
    | "do"
    | "repeat";
type Bracket = "(" | "[" | "{";
type TypeBracket = `type${Bracket | "<"}`;
type ContextType =
    | Block
    | Bracket
    | TypeBracket
    | "@["
    | "params"
    | "for"
    | "while"
    | "until"
    | "ifexpr";

// The role of the next name or symbol, where position decides it.
type Expect =
    | "member"
    | "library"
    | "libraryMember"
    | "condition"
    | "export"
    | "local"
    | "localEnd"
    | "param"
    | "for"
    | "annotation"
    | "typeName"
    | "typeHead"
    | "functionName"
    | "functionPath"
    | "functionHead"
    | "className"
    | "classHead"
    | "field"
    | null;

// Progress through a type expression, see tokenType.
type TypeProgress = "operand" | "typeof" | "complete" | null;

// Contexts and name lists are immutable linked lists: CodeMirror snapshots the state with a
// shallow copy, so changing one in place would corrupt the snapshots of earlier lines.

interface NameList {
    readonly name: string;
    readonly next: NameList | null;
}

interface Context {
    readonly type: ContextType;
    readonly prev: Context | null;
    readonly depth: number;
    /** Names in scope. */
    readonly vars: NameList | null;
    /** Names declared by a statement that is still being read. */
    readonly pending: NameList | null;
    /** Whether a function is declared as a local. */
    readonly isLocal?: boolean;
    /** Values of the state to restore when a bracket closes. */
    readonly operand?: boolean;
    readonly expect?: Expect;
    readonly resume?: TypeProgress;
}

type ContextProps = Partial<Omit<Context, "type" | "depth">>;

type Tokenizer = (stream: StringStream, state: State) => Style;

interface State {
    basecol: number;
    /** Tokenizer for a string or comment that spans lines. */
    tokenize: Tokenizer | null;
    context: Context;
    expect: Expect;
    /** Whether the next token has to start an expression. */
    operand: boolean;
    type: TypeProgress;
}

const wordSet = (words: string): ReadonlySet<string | null> =>
    new Set(words.split(" "));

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
const TYPE_OPENERS: Record<string, TypeBracket> = {
    ")": "type(",
    "]": "type[",
    "}": "type{",
    ">": "type<",
};

function pushContext(
    state: State,
    type: ContextType,
    props?: ContextProps,
): void {
    const prev = state.context;
    state.context = {
        type,
        prev,
        depth: prev.depth + (UNINDENTED.has(type) ? 0 : 1),
        vars: null,
        pending: null,
        ...props,
    };
}

// The module context is the only one without a parent, and it is never popped.
function parentOf(context: Context): Context {
    return context.prev ?? context;
}

function popContext(state: State): void {
    state.context = parentOf(state.context);
}

function updateContext(state: State, props: ContextProps): void {
    state.context = { ...state.context, ...props };
}

function unwindTo(state: State, ...types: ContextType[]): void {
    while (
        !BLOCKS.has(state.context.type) &&
        !types.includes(state.context.type)
    )
        popContext(state);
}

function addNames(
    list: NameList | null,
    names: NameList | null,
): NameList | null {
    for (; names; names = names.next) list = { name: names.name, next: list };
    return list;
}

function declare(state: State, name: string): void {
    updateContext(state, { pending: { name, next: state.context.pending } });
}

function declareInParent(state: State, name: string): void {
    const prev = parentOf(state.context);
    updateContext(state, {
        prev: { ...prev, vars: { name, next: prev.vars } },
    });
}

function commitPending(state: State): void {
    const { vars, pending } = state.context;
    if (pending)
        updateContext(state, { vars: addNames(vars, pending), pending: null });
}

function isInScope(state: State, name: string): boolean {
    for (
        let context: Context | null = state.context;
        context;
        context = context.prev
    )
        for (let v = context.vars; v; v = v.next)
            if (v.name === name) return true;
    return false;
}

function resolve(state: State, name: string): Style {
    if (isInScope(state, name)) return "variable-2";
    return BUILTINS.has(name) || LIBRARIES.has(name) ? "builtin" : "variable";
}

function beginOperand(state: State): void {
    state.expect = null;
    state.operand = true;
}

function endOperand(state: State): void {
    state.expect = null;
    state.operand = false;
}

function beginCondition(state: State): void {
    state.expect = "condition";
    state.operand = true;
}

// A local only comes into scope after its own statement: in `local x = x`, the second x is
// not the one being declared.
function startStatement(state: State): void {
    unwindTo(state);
    commitPending(state);
    endOperand(state);
}

// Runs a tokenizer that stays active on the following lines until it clears `state.tokenize`.
function enter(
    tokenizer: Tokenizer,
    stream: StringStream,
    state: State,
): Style {
    state.tokenize = tokenizer;
    return tokenizer(stream, state);
}

function tokenString(quote: string): Tokenizer {
    return (stream, state) => {
        state.tokenize = null;
        let ch: string | null;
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

function tokenLongBracket(level: number, style: Style): Tokenizer {
    const closing = "]" + "=".repeat(level) + "]";
    return (stream, state) => {
        if (stream.skipTo(closing)) {
            stream.match(closing);
            state.tokenize = null;
        } else {
            stream.skipToEnd();
        }
        return style;
    };
}

function startString(stream: StringStream): Tokenizer | null {
    const opening = stream.match(/^(?:(["'])|\[(=*)\[)/);
    if (!opening) return null;
    const [, quote, level = ""] = opening;
    return quote
        ? tokenString(quote)
        : tokenLongBracket(level.length, "string");
}

function tokenInterpolatedString(stream: StringStream, state: State): Style {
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

function tokenBase(stream: StringStream, state: State): Style {
    const comment = stream.match(/^--(?:\[(=*)\[)?/);
    if (comment) {
        if (comment[1] === undefined) {
            stream.skipToEnd();
            return "comment";
        }
        return enter(
            tokenLongBracket(comment[1].length, "comment"),
            stream,
            state,
        );
    }

    if (state.type) {
        const style = tokenType(stream, state);
        if (style !== undefined) return style;
        leaveType(state);
    }

    return tokenValue(stream, state);
}

function tokenValue(stream: StringStream, state: State): Style {
    if (stream.match(IDENTIFIER)) return tokenWord(stream, state);

    if (stream.match(NUMBER)) {
        endOperand(state);
        return "number";
    }

    const string = startString(stream);
    if (string) {
        endOperand(state);
        return enter(string, stream, state);
    }

    if (stream.eat("`")) return enter(tokenInterpolatedString, stream, state);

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

function tokenWord(stream: StringStream, state: State): Style {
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
function isContextualKeyword(stream: StringStream, state: State): boolean {
    const { expect, operand } = state;
    const word = stream.current();
    const next = stream.match(/^\s+([a-zA-Z_]\w*)/, false)?.[1] ?? null;
    const isBeforeName = next !== null;

    // `if const x = f() then`
    if (expect === "condition")
        return word === "const" && isBeforeName && !RESERVED.has(next);
    // `local class Point`, as opposed to `local class = 1`
    if (expect === "local")
        return (
            (word === "class" && isBeforeName) ||
            (word === "open" && next === "class")
        );
    if (operand || NAMING.has(expect)) return false;

    switch (word) {
        case "class":
        case "const":
        case "export":
        case "type":
            return isBeforeName;
        case "open":
            return next === "class";
        case "extends":
            return isBeforeName && expect === "classHead";
        case "private":
        case "public":
            return isBeforeName && state.context.type === "class";
        case "continue":
            return (
                isBeforeName || stream.match(/^\s*(?:$|;|--)/, false) !== null
            );
        default:
            return false;
    }
}

function tokenKeyword(word: string, state: State): Style {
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
function tokenFunctionName(stream: StringStream, state: State): Style {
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

function tokenOperator(stream: StringStream, state: State): Style {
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

function tokenPunctuation(ch: string | null, state: State): Style {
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

function tokenColon(state: State): void {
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

function closeBracket(ch: keyof typeof OPENERS, state: State): Style {
    let context = state.context;
    while (!BLOCKS.has(context.type) && !OPENERS[ch].has(context.type))
        context = parentOf(context);

    if (context.type === "interpolation" && ch === "}") {
        state.context = parentOf(context);
        state.tokenize = tokenInterpolatedString;
        return "string-2";
    }
    if (BLOCKS.has(context.type)) return null; // unmatched

    state.context = parentOf(context);
    endOperand(state);

    if (context.type === "@[") {
        state.operand = context.operand ?? false;
        return "meta";
    }
    if (context.type === "params") {
        updateContext(state, {
            vars: addNames(state.context.vars, context.pending),
        });
        state.expect = "annotation";
    } else if (context.resume) {
        state.type = context.resume;
        state.expect = context.expect ?? null;
    }
    return null;
}

// `state.type` is "operand" where a type is required and "complete" once there is one. A
// complete type outside brackets ends at the first token that cannot extend it, which is
// reported by returning undefined.
function tokenType(stream: StringStream, state: State): Style | undefined {
    const isNested = TYPE_BRACKETS.has(state.context.type);
    const canStart = isNested || state.type !== "complete";

    const word = stream.match(IDENTIFIER, false);
    if (word) {
        if (!canStart || RESERVED.has(word[0])) return undefined;
        stream.match(IDENTIFIER);
        return tokenTypeWord(stream, state);
    }

    const string = canStart && startString(stream);
    if (string) {
        state.type = "complete";
        return enter(string, stream, state);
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
        const bracket = stream.current() as Bracket;
        if (state.type === "typeof") {
            pushContext(state, bracket, {
                resume: "complete",
                expect: state.expect,
            });
            state.type = null;
            beginOperand(state);
        } else {
            pushContext(state, `type${bracket}`, { resume: "complete" });
            state.type = "operand";
        }
        return null;
    }

    if (!isNested) return undefined;

    if (stream.match(/^[,;:=]/)) {
        state.type = "operand";
        return stream.current() === "=" ? "operator" : null;
    }

    if (TYPE_OPENERS[stream.peek() ?? ""] === state.context.type) {
        state.type = state.context.resume ?? null;
        popContext(state);
        return stream.next() === ">" ? "operator" : null;
    }

    return undefined;
}

function tokenTypeWord(stream: StringStream, state: State): Style {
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

function leaveType(state: State): void {
    while (TYPE_BRACKETS.has(state.context.type)) popContext(state);
    state.type = null;
}

// The published types do not know `electricInput` or the argument of `startState`.
interface LuauMode extends CodeMirror.Mode<State> {
    startState: (basecol?: number) => State;
    electricInput: RegExp;
}

CodeMirror.defineMode("luau", (config): LuauMode => {
    const indentUnit = config.indentUnit || 4;

    return {
        startState: (basecol = 0) => ({
            basecol,
            tokenize: null,
            context: {
                type: "module",
                prev: null,
                depth: 0,
                vars: null,
                pending: null,
            },
            expect: null,
            operand: false,
            type: null,
        }),

        token(stream, state) {
            if (state.tokenize) return state.tokenize(stream, state);
            if (stream.eatSpace()) return null;
            return tokenBase(stream, state);
        },

        indent(state, textAfter) {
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
