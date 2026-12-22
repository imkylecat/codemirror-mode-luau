import CodeMirror from "codemirror";

CodeMirror.defineMode("luau", function (config) {
    const indentUnit = config.indentUnit || 4;

    const keywords =
        /\b(function|export|end|if|then|else|elseif|while|do|for|in|repeat|until|return|local|const|break|continue|not|and|or)\b/;
    const globals =
        /\b(print|warn|error|assert|pcall|xpcall|select|type|typeof|tostring|tonumber|next|unpack|rawget|rawset|rawequal|rawlen|collectgarbage|require|loadstring|math|table|string|coroutine|os|buffer|io|debug|utf8|bit32|vector|task|package|_G|shared|game|workspace|script|Enum|Instance|Vector2|Vector3|CFrame|Color3|UDim|UDim2|Ray|Rect|Region3|NumberRange|NumberSequence|ColorSequence|TweenInfo|BrickColor|Random|DateTime|Font|PhysicalProperties|pairs|ipairs|setmetatable|getmetatable|newproxy)\b/;

    // Tokens that open a block, and those that close one.
    const indentTokens = /^(?:function|if|do|repeat)$/;
    const dedentTokens = /^(?:end|until)$/;
    const dedentPartial = /^\s*(?:end\b|until\b|else\b|elseif\b|\)|\})/;

    function longBracket(level, style) {
        const closing = new RegExp("\\]={" + level + "}\\]");
        return function (stream, state) {
            while (!stream.eol()) {
                if (stream.match(closing)) {
                    state.tokenize = null;
                    return style;
                }
                stream.next();
            }
            return style;
        };
    }

    function backtickString(stream, state) {
        while (!stream.eol()) {
            if (stream.match(/\\./)) continue;
            if (stream.match(/`/)) {
                state.tokenize = null;
                return "string";
            }
            if (stream.match(/\{/)) {
                state.tokenize = backtickInterpolation;
                state.interpDepth = 1;
                return "string";
            }
            stream.next();
        }
        return "string";
    }

    function backtickInterpolation(stream, state) {
        if (stream.match(/\{/)) {
            state.interpDepth += 1;
            return "bracket";
        }

        if (stream.match(/\}/)) {
            state.interpDepth -= 1;
            if (state.interpDepth <= 0) {
                state.tokenize = backtickString;
                return "string";
            }
            return "bracket";
        }

        return tokenize(stream, state);
    }

    function tokenize(stream, state) {
        if (stream.eatSpace()) return null;

        // These only ever describe the token that immediately follows them.
        const afterFunction = state.afterFunction;
        const afterDot = state.afterDot;
        state.afterFunction = false;
        state.afterDot = false;

        // --[[ ]] and --[==[ ]==]
        let match = stream.match(/--\[(=*)\[/);
        if (match) {
            state.tokenize = longBracket(match[1].length, "comment");
            return state.tokenize(stream, state);
        }

        if (stream.match(/--/)) {
            stream.skipToEnd();
            return "comment";
        }

        // [[ ]] and [==[ ]==]
        match = stream.match(/\[(=*)\[/);
        if (match) {
            state.tokenize = longBracket(match[1].length, "string");
            return state.tokenize(stream, state);
        }

        if (stream.match(/`/)) {
            state.tokenize = backtickString;
            return "string";
        }

        if (stream.match(/"([^"\\]|\\.)*"?/)) return "string";
        if (stream.match(/'([^'\\]|\\.)*'?/)) return "string";

        if (stream.match(/0[xX][0-9a-fA-F][0-9a-fA-F_]*/)) return "number";
        if (stream.match(/0[bB][01][01_]*/)) return "number";
        if (
            stream.match(
                /(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?/
            )
        )
            return "number";

        if (stream.match(/\b(true|false|nil)\b/)) return "atom";

        if (stream.match(/@[a-zA-Z_]\w*/)) return "meta";

        // `type Name =` / `type Name<T> =` is a declaration; bare `type(x)` is the
        // stdlib function and is left to `globals` below.
        if (stream.match(/\btype\b(?=\s+[a-zA-Z_]\w*\s*[=<])/)) {
            state.afterTypeKeyword = true;
            return "keyword";
        }

        if (state.afterTypeKeyword && stream.match(/[a-zA-Z_]\w*/)) {
            state.afterTypeKeyword = false;
            return "type";
        }

        // `function foo.bar:baz()` — only the last segment is the definition.
        if (afterFunction && stream.match(/[a-zA-Z_]\w*/)) {
            if (stream.match(/\s*[.:]/, false)) {
                state.afterFunction = true;
                return "variable";
            }
            return "def";
        }

        // A field access is never a keyword or a builtin: `t.type`, `t.print`.
        if (afterDot && stream.match(/[a-zA-Z_]\w*/)) return "property";

        if (stream.match(keywords)) {
            const word = stream.current();
            if (indentTokens.test(word)) state.indentDepth += 1;
            else if (dedentTokens.test(word)) state.indentDepth -= 1;
            if (word === "function") state.afterFunction = true;
            return "keyword";
        }

        if (stream.match(/\bself\b/)) return "variable-3";

        if (state.afterColon && stream.match(/[a-zA-Z_]\w*/)) {
            state.afterColon = false;
            return "type";
        }

        if (stream.match(globals)) return "builtin";

        if (stream.match(/[a-zA-Z_]\w*/)) {
            if (stream.match(/\s*&\s*{/, false)) return "type";

            const currentPos = stream.pos;
            if (
                stream.match(
                    /\s*:\s*[a-zA-Z_]\w*\s*,|\s*,\s*[a-zA-Z_]\w*\s*|\s*\)\s*(do)?/,
                    false
                )
            ) {
                stream.pos = currentPos;
                return "variable-2";
            }

            return "variable";
        }

        // `::` type assertion and `->` function-type arrow both introduce a type.
        if (stream.match(/::|->/)) {
            state.afterColon = true;
            return "operator";
        }

        if (stream.match(/\.\.\./)) return "variable-3";
        if (stream.match(/\.\.=?/)) return "operator";

        if (stream.match(/\./)) {
            state.afterDot = true;
            state.afterFunction = afterFunction;
            return "operator";
        }

        if (stream.match(/:/)) {
            const currentPos = stream.pos;
            if (afterFunction || stream.match(/\s*[a-zA-Z_]\w*\s*[({"'`]/, false)) {
                stream.pos = currentPos;
                state.afterDot = true;
                state.afterFunction = afterFunction;
                return "operator";
            }
            state.afterColon = true;
            return "operator";
        }

        if (stream.match(/\|/)) {
            state.afterColon = true;
            return "operator";
        }

        if (stream.match(/[([]/)) {
            state.indentDepth += 1;
            state.afterColon = false;
            return "bracket";
        }

        if (stream.match(/[)\]]/)) {
            state.indentDepth -= 1;
            state.afterColon = false;
            return "bracket";
        }

        if (stream.match(/\{/)) {
            state.indentDepth += 1;
            return "bracket";
        }

        if (stream.match(/\}/)) {
            state.indentDepth -= 1;
            return "bracket";
        }

        if (stream.match(/\/\/=|[+\-*/%^]=|==|~=|<=|>=|\/\/|[=+\-*/%^<>?#&~]/)) {
            state.afterColon = false;
            return "operator";
        }

        stream.next();
        return null;
    }

    return {
        startState: function (basecol) {
            return {
                basecol: basecol || 0,
                indentDepth: 0,
                interpDepth: 0,
                tokenize: null,
                afterColon: false,
                afterDot: false,
                afterFunction: false,
                afterTypeKeyword: false,
            };
        },

        token: function (stream, state) {
            if (state.tokenize) {
                return state.tokenize(stream, state);
            }

            return tokenize(stream, state);
        },

        indent: function (state, textAfter) {
            const closing = dedentPartial.test(textAfter);
            const depth = Math.max(state.indentDepth - (closing ? 1 : 0), 0);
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
