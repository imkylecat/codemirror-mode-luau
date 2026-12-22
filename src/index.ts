import CodeMirror, { type StringStream } from "codemirror";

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
    | "string error"
    | "string-2"
    | "string-2 error"
    | "type"
    | "variable"
    | "variable-2"
    | null;

type Bracket = "(" | "[" | "{";
type TypeBracket = `type${Bracket | "<"}`;
type ContextType =
    | "module"
    | "interpolation"
    | "function"
    | "class"
    | "if"
    | "do"
    | "repeat"
    | Bracket
    | TypeBracket
    | "@["
    | "params"
    | "for"
    | "while"
    | "until"
    | "ifexpr";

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

type TypeProgress = "operand" | "typeof" | "complete" | null;

interface Context {
    readonly type: ContextType;
    readonly prev: Context | null;
    readonly depth: number;
    readonly vars: readonly string[];
    readonly pending: readonly string[];
    readonly isLocal?: boolean;
    readonly operand?: boolean;
    readonly expect?: Expect;
    readonly resume?: TypeProgress;
}

type Tokenizer = (stream: StringStream, state: State) => Style;

interface State {
    basecol: number;
    tokenize: Tokenizer | null;
    context: Context;
    expect: Expect;
    operand: boolean;
    type: TypeProgress;
}

interface LuauMode extends CodeMirror.Mode<State> {
    startState: (basecol?: number) => State;
    electricInput: RegExp;
    closeBrackets: string;
    fold: string;
}

const KEYWORDS = new Set(
    (
        "and break do else elseif end for function if in local not or repeat " +
        "return then until while"
    ).split(" "),
);
const ATOMS = new Set("true false nil".split(" "));
const LIBRARIES = new Set(
    (
        "bit32 buffer class coroutine debug io math os package string table task " +
        "types utf8 vector"
    ).split(" "),
);
const BUILTINS = new Set(
    (
        "_G _VERSION assert collectgarbage error gcinfo getfenv getmetatable " +
        "ipairs loadstring newproxy next pairs pcall print rawequal rawget rawlen " +
        "rawset require select setfenv setmetatable tonumber tostring type typeof " +
        "unpack warn xpcall delay elapsedTime game plugin script shared spawn tick " +
        "time wait workspace Axes BrickColor CFrame Color3 ColorSequence " +
        "ColorSequenceKeypoint Content DateTime DockWidgetPluginGuiInfo Enum Faces " +
        "Font Instance NumberRange NumberSequence NumberSequenceKeypoint " +
        "OverlapParams Path2DControlPoint PathWaypoint PhysicalProperties Random " +
        "Ray RaycastParams Rect Region3 Region3int16 SharedTable TweenInfo UDim " +
        "UDim2 Vector2 Vector2int16 Vector3 Vector3int16"
    ).split(" "),
);
const BLOCKS = new Set<ContextType>([
    "module",
    "interpolation",
    "function",
    "class",
    "if",
    "do",
    "repeat",
]);
const TYPE_BRACKETS = new Set<ContextType>([
    "type(",
    "type[",
    "type{",
    "type<",
]);
const IDENTIFIER = /^[a-zA-Z_]\w*/;

function pushContext(
    state: State,
    type: ContextType,
    props?: Partial<Context>,
): void {
    state.context = {
        type,
        prev: state.context,
        depth:
            state.context.depth +
            (/^(?:interpolation|for|while|until|ifexpr|type<)$/.test(type)
                ? 0
                : 1),
        vars: [],
        pending: [],
        ...props,
    };
}

function unwindTo(state: State, ...types: ContextType[]): void {
    while (
        !BLOCKS.has(state.context.type) &&
        !types.includes(state.context.type)
    )
        state.context = state.context.prev!;
}

function commitPending(state: State): void {
    state.context = {
        ...state.context,
        vars: [...state.context.vars, ...state.context.pending],
        pending: [],
    };
}

function declareInParent(state: State, name: string): void {
    const prev = state.context.prev!;
    state.context = {
        ...state.context,
        prev: { ...prev, vars: [...prev.vars, name] },
    };
}

function resolve(state: State, name: string): Style {
    for (
        let context: Context | null = state.context;
        context;
        context = context.prev
    )
        if (context.vars.includes(name)) return "variable-2";
    return BUILTINS.has(name) || LIBRARIES.has(name) ? "builtin" : "variable";
}

function beginOperand(state: State, expect: Expect = null): void {
    state.expect = expect;
    state.operand = true;
}

function endOperand(state: State, expect: Expect = null): void {
    state.expect = expect;
    state.operand = false;
}

function startStatement(state: State): void {
    unwindTo(state);
    commitPending(state);
    endOperand(state);
}

function tokenString(quote: string): Tokenizer {
    const style = quote === "`" ? "string-2" : "string";

    return (stream, state) => {
        if (stream.current() === "" && stream.peek() === "\\") {
            const isValid = stream.match(
                /^\\(?:x[\da-fA-F]{2}|u\{[\da-fA-F]{1,16}\}|\d{1,2}(?!\d)|[01]\d\d|2[0-4]\d|25[0-5]|[^xu\d]|$)/,
            );
            if (!isValid) stream.match(/^\\./);
            if (stream.eol() && !/^\\z?$/.test(stream.current()))
                state.tokenize = null;
            return isValid ? "string-2" : `${style} error`;
        }

        while (!stream.eol() && stream.peek() !== "\\") {
            const ch = stream.next();
            if (ch === quote) {
                state.tokenize = null;
                return style;
            }
            if (ch === "{" && quote === "`") {
                state.tokenize = null;
                pushContext(state, "interpolation");
                beginOperand(state);
                return style;
            }
        }
        if (stream.eol()) state.tokenize = null;
        return style;
    };
}

function tokenLongBracket(level: string, style: Style): Tokenizer {
    return (stream, state) => {
        if (stream.skipTo(`]${level}]`)) {
            stream.match(`]${level}]`);
            state.tokenize = null;
        } else {
            stream.skipToEnd();
        }
        return style;
    };
}

CodeMirror.defineMode("luau", (config): LuauMode => ({
    startState: (basecol = 0) => ({
        basecol,
        tokenize: null,
        context: {
            type: "module",
            prev: null,
            depth: 0,
            vars: [],
            pending: [],
        },
        expect: null,
        operand: false,
        type: null,
    }),

    token(stream, state): Style {
        if (state.tokenize) return state.tokenize(stream, state);
        if (stream.eatSpace()) return null;

        const comment = stream.match(/^--(?:\[(=*)\[)?/);
        if (comment) {
            if (comment[1] === undefined) {
                stream.skipToEnd();
                return "comment";
            }
            state.tokenize = tokenLongBracket(comment[1], "comment");
            return state.tokenize(stream, state);
        }

        const isNested = TYPE_BRACKETS.has(state.context.type);

        const string = stream.match(/^(?:(["'`])|\[(=*)\[)/);
        if (string) {
            if (state.type === "operand" || (state.type && isNested)) {
                state.type = "complete";
            } else {
                state.type = null;
                endOperand(state);
            }
            state.tokenize = string[1]
                ? tokenString(string[1])
                : tokenLongBracket(string[2] ?? "", "string");
            return state.tokenize(stream, state);
        }

        if (state.type) {
            const word = stream.match(IDENTIFIER, false)?.[0];
            const canStart = isNested || state.type !== "complete";

            if (word) {
                if (canStart && !KEYWORDS.has(word)) {
                    stream.match(IDENTIFIER);

                    if (ATOMS.has(word)) {
                        state.type = "complete";
                        return "atom";
                    }
                    if (state.context.type === "type{") {
                        if (
                            /^(?:read|write)$/.test(word) &&
                            stream.match(/^(?:\s+[a-zA-Z_]|\s*\[)/, false)
                        )
                            return "keyword";
                        if (stream.match(/^\s*:/, false)) return "property";
                    }
                    if (
                        state.context.type === "type(" &&
                        stream.match(/^\s*:/, false)
                    )
                        return "variable";
                    if (word === "typeof" && stream.match(/^\s*\(/, false)) {
                        state.type = "typeof";
                        return "keyword";
                    }
                    state.type = "complete";
                    return "type";
                }
            } else {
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
                    if (state.type === "typeof") {
                        pushContext(state, "(", {
                            resume: "complete",
                            expect: state.expect,
                        });
                        state.type = null;
                        beginOperand(state);
                    } else {
                        pushContext(
                            state,
                            `type${stream.current() as Bracket}`,
                            { resume: "complete" },
                        );
                        state.type = "operand";
                    }
                    return null;
                }

                if (isNested) {
                    if (stream.match(/^[,;:=]/)) {
                        state.type = "operand";
                        return stream.current() === "=" ? "operator" : null;
                    }

                    if (
                        /^type(?:\(\)|\[\]|\{\}|<>)$/.test(
                            state.context.type + stream.peek(),
                        )
                    ) {
                        state.type = state.context.resume ?? null;
                        state.context = state.context.prev!;
                        return stream.next() === ">" ? "operator" : null;
                    }
                }
            }

            while (TYPE_BRACKETS.has(state.context.type))
                state.context = state.context.prev!;
            state.type = null;
        }

        if (stream.match(IDENTIFIER)) {
            const word = stream.current();

            if (ATOMS.has(word)) {
                endOperand(state);
                return "atom";
            }

            let isKeyword = KEYWORDS.has(word);
            if (!isKeyword && state.context.type === "@[") return "meta";
            if (!isKeyword) {
                const next = stream.match(/^\s+([a-zA-Z_]\w*)/, false)?.[1];

                if (state.expect === "condition") {
                    isKeyword =
                        word === "const" &&
                        next !== undefined &&
                        !KEYWORDS.has(next);
                } else if (state.expect === "local") {
                    isKeyword =
                        (word === "class" && next !== undefined) ||
                        (word === "open" && next === "class");
                } else if (
                    !state.operand &&
                    !/^(?:member|libraryMember|param|for|typeName|functionName|functionPath|className|field)$/.test(
                        state.expect ?? "",
                    )
                ) {
                    switch (word) {
                        case "class":
                        case "const":
                        case "export":
                        case "type":
                            isKeyword = next !== undefined;
                            break;
                        case "open":
                            isKeyword = next === "class";
                            break;
                        case "extends":
                            isKeyword =
                                next !== undefined &&
                                state.expect === "classHead";
                            break;
                        case "private":
                        case "public":
                            isKeyword =
                                next !== undefined &&
                                state.context.type === "class";
                            break;
                        case "continue":
                            isKeyword =
                                next !== undefined ||
                                Boolean(stream.match(/^\s*(?:$|;|--)/, false));
                    }
                }
            }

            if (isKeyword) {
                switch (word) {
                    case "local":
                    case "const":
                        if (state.expect !== "condition") startStatement(state);
                        endOperand(state, "local");
                        break;

                    case "class":
                        if (state.expect !== "local") startStatement(state);
                        pushContext(state, "class");
                        state.expect = "className";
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

                    case "open":
                        break;

                    case "return":
                        startStatement(state);
                        state.operand = true;
                        break;

                    case "while":
                        startStatement(state);
                        pushContext(state, "while");
                        beginOperand(state, "condition");
                        break;

                    case "function": {
                        const isLocal =
                            state.expect === "local" ||
                            state.expect === "export";
                        if (!state.operand && !isLocal) startStatement(state);
                        pushContext(state, "function", { isLocal });
                        endOperand(
                            state,
                            state.operand ? "functionHead" : "functionName",
                        );
                        break;
                    }

                    case "if":
                        if (state.operand) {
                            pushContext(state, "ifexpr");
                        } else {
                            startStatement(state);
                            pushContext(state, "if");
                        }
                        beginOperand(state, "condition");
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
                        if (type === "ifexpr" || type === "if")
                            state.context = state.context.prev!;
                        if (
                            type === "if" ||
                            (type === "ifexpr" && word === "elseif")
                        )
                            pushContext(state, type);
                        if (word === "elseif") beginOperand(state, "condition");
                        else if (type === "ifexpr") beginOperand(state);
                        else endOperand(state);
                        break;
                    }

                    case "for":
                        startStatement(state);
                        pushContext(state, "for");
                        state.expect = "for";
                        break;

                    case "do":
                        unwindTo(state, "for", "while");
                        if (BLOCKS.has(state.context.type)) {
                            startStatement(state);
                            pushContext(state, "do");
                        } else {
                            state.context = {
                                ...state.context,
                                type: "do",
                                depth: state.context.depth + 1,
                                vars: state.context.pending,
                                pending: [],
                            };
                        }
                        endOperand(state);
                        break;

                    case "repeat":
                        startStatement(state);
                        pushContext(state, "repeat");
                        break;

                    case "until":
                        startStatement(state);
                        if (state.context.type === "repeat") {
                            state.context = {
                                ...state.context,
                                type: "until",
                                depth: state.context.depth - 1,
                            };
                        }
                        beginOperand(state);
                        break;

                    case "end":
                        unwindTo(state);
                        if (
                            !/^(?:module|interpolation)$/.test(
                                state.context.type,
                            )
                        )
                            state.context = state.context.prev!;
                        endOperand(state);
                        break;

                    default:
                        beginOperand(state);
                }
                return "keyword";
            }

            switch (state.expect) {
                case "member":
                    endOperand(state);
                    return "property";
                case "libraryMember":
                    endOperand(state);
                    return "builtin";
                case "local":
                case "param":
                case "for":
                    state.context = {
                        ...state.context,
                        pending: [...state.context.pending, word],
                    };
                    if (state.expect === "local") state.expect = "localEnd";
                    return "def";
                case "typeName":
                    state.expect = "typeHead";
                    return "type";
                case "functionName":
                case "functionPath":
                    if (stream.match(/^\s*[.:]/, false)) {
                        if (state.expect === "functionPath") return "property";
                        state.expect = "functionPath";
                        return resolve(state, word);
                    }
                    if (state.context.isLocal) declareInParent(state, word);
                    state.expect = "functionHead";
                    return "def";
                case "className":
                    declareInParent(state, word);
                    state.expect = "classHead";
                    return "def";
                case "field":
                    state.expect = "annotation";
                    return "property";
            }

            if (
                state.context.type === "{" &&
                state.operand &&
                stream.match(/^\s*=(?!=)/, false)
            ) {
                endOperand(state);
                return "property";
            }

            if (
                !state.operand &&
                (BLOCKS.has(state.context.type) ||
                    state.context.type === "until")
            )
                startStatement(state);

            const style = resolve(state, word);
            endOperand(
                state,
                style === "builtin" && LIBRARIES.has(word) ? "library" : null,
            );
            return style;
        }

        if (stream.match(/^\.?\d[\d._]*(?:[eE][+-]?)?\w*/)) {
            endOperand(state);
            return /^(?:0[xX]_*[\da-fA-F][\da-fA-F_]*|0[bB]_*[01][01_]*|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?_*\d[\d_]*)?)$/.test(
                stream.current(),
            )
                ? "number"
                : "error";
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

        if (stream.match("<<")) {
            pushContext(state, "type<", { resume: null });
            pushContext(state, "type<", { resume: "complete" });
            state.type = "operand";
            return "operator";
        }

        if (stream.match(/^(?:\.\.=?|\/\/=?|[-+*/%^<>=~]=|[-+*/%^<>=~#?&|])/)) {
            if (
                stream.current() === "<" &&
                (state.expect === "functionHead" || state.expect === "typeHead")
            ) {
                pushContext(state, "type<", { resume: null });
                state.type = "operand";
            } else if (
                stream.current() === "=" &&
                state.expect === "typeHead"
            ) {
                endOperand(state);
                state.type = "operand";
            } else {
                beginOperand(state);
            }
            return "operator";
        }

        const ch = stream.next();
        switch (ch) {
            case ".":
                if (state.expect === "library") state.expect = "libraryMember";
                else if (state.expect !== "functionPath")
                    state.expect = "member";
                return null;

            case ":":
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
                        state.context = {
                            ...state.context,
                            vars: [...state.context.vars, "self"],
                        };
                        break;
                    default:
                        state.expect = "member";
                }
                return null;

            case ",":
                if (state.expect === "localEnd") state.expect = "local";
                else if (state.expect !== "param" && state.expect !== "for")
                    beginOperand(state);
                return null;

            case ";":
                if (state.context.type === "{") beginOperand(state);
                else startStatement(state);
                return null;

            case "(":
            case "[":
            case "{":
                if (
                    ch === "(" &&
                    (state.expect === "functionHead" ||
                        state.expect === "functionName")
                ) {
                    pushContext(state, "params");
                    state.expect = "param";
                } else {
                    pushContext(state, ch);
                    beginOperand(state);
                }
                return null;

            case ")":
            case "]":
            case "}": {
                let context = state.context;
                while (
                    !BLOCKS.has(context.type) &&
                    !/^(?:(?:\(|params)\)|@?\[\]|\{\})$/.test(context.type + ch)
                )
                    context = context.prev!;

                if (context.type === "interpolation" && ch === "}") {
                    state.context = context.prev!;
                    state.tokenize = stream.eol() ? null : tokenString("`");
                    endOperand(state);
                    return "string-2";
                }
                if (BLOCKS.has(context.type)) return null;

                state.context = context.prev!;
                endOperand(state);

                if (context.type === "@[") {
                    state.operand = context.operand ?? false;
                    return "meta";
                }
                if (context.type === "params") {
                    state.context = {
                        ...state.context,
                        vars: [...state.context.vars, ...context.pending],
                    };
                    state.expect = "annotation";
                } else if (context.resume) {
                    state.type = context.resume;
                    state.expect = context.expect ?? null;
                }
                return null;
            }
        }
        return "error";
    },

    indent: (state, textAfter) =>
        state.basecol +
        (config.indentUnit || 4) *
            Math.max(
                state.context.depth -
                    (/^\s*(?:(?:end|until|else|elseif)\b|[)\]}])/.test(
                        textAfter,
                    )
                        ? 1
                        : 0),
                0,
            ),

    electricInput: /^\s*(?:end|until|else|elseif|[)\]}])$/,
    closeBrackets: "()[]{}''\"\"``",
    lineComment: "--",
    blockCommentStart: "--[[",
    blockCommentEnd: "]]",
    fold: "indent",
}));

CodeMirror.registerHelper("hintWords", "luau", [
    ...KEYWORDS,
    ...ATOMS,
    ...LIBRARIES,
    ...BUILTINS,
    "class",
    "const",
    "continue",
    "export",
    "type",
]);

CodeMirror.defineMIME("text/x-lua", "luau");
CodeMirror.defineMIME("text/x-luau", "luau");
