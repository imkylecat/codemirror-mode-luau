import CodeMirror from "codemirror";

CodeMirror.defineMode("luau", function () {
    const keywords = /\b(function|export|type|end|if|then|else|elseif|while|do|for|in|repeat|until|return|local|const|not|and|or)\b/;
    const globals = /\b(print|math|table|string|coroutine|Vector2|Vector3|UDim|UDim2|os|buffer|io|debug|package|require|_G|shared|game|pairs|ipairs|setmetatable|getmetatable|newproxy)\b/;

    function longComment(stream, state) {
        while (!stream.eol()) {
            if (stream.match(/\]\]/)) {
                state.tokenize = null;
                break;
            }
            stream.next();
        }
        return "comment";
    }

    function backtickString(stream, state) {
        while (!stream.eol()) {
            if (stream.match(/`/)) {
                state.tokenize = null;
                return "string";
            }
            if (stream.match(/\{/)) {
                state.tokenize = backtickInterpolation;
                return "string";
            }
            stream.next();
        }
        return "string";
    }

    function backtickInterpolation(stream, state) {
        if (stream.match(/\}/)) {
            state.tokenize = backtickString;
            return "string";
        }
        return tokenize(stream, state);
    }

    function tokenize(stream, state) {
        if (stream.eatSpace()) return null;

        if (stream.match(/--\[\[/)) {
            state.tokenize = longComment;
            return longComment(stream, state);
        }

        if (stream.match(/--/)) {
            stream.skipToEnd();
            return "comment";
        }

        if (stream.match(/`/)) {
            state.tokenize = backtickString;
            return "string";
        }

        if (stream.match(/"([^"\\]|\\.)*"?/)) return "string";
        if (stream.match(/'([^'\\]|\\.)*'?/)) return "string";

        if (stream.match(/\b\d+(\.\d+)?\b/)) return "number";

        if (stream.match(/\b(true|false)\b/)) return "atom";

        if (stream.match(/@[a-zA-Z_]\w*/)) return "meta";

        if (stream.match(/\btype\b/)) {
            state.afterTypeKeyword = true;
            return "keyword";
        }

        if (state.afterTypeKeyword && stream.match(/[a-zA-Z_]\w*/)) {
            state.afterTypeKeyword = false;
            return "type";
        }

        if (stream.match(keywords)) return "keyword";

        if (stream.match(/\bself\b/)) return "variable-3";

        if (state.afterColon && stream.match(/[a-zA-Z_]\w*/)) {
            state.afterColon = false;
            return "type";
        }

        if (stream.match(globals)) return "builtin";

        if (stream.match(/[a-zA-Z_]\w*/)) {
            if (stream.match(/\s*&\s*{/, false)) return "type";

            const currentPos = stream.pos;
            if (stream.match(/\s*:\s*[a-zA-Z_]\w*\s*,|\s*,\s*[a-zA-Z_]\w*\s*|\s*\)\s*(do)?/, false)) {
                stream.pos = currentPos;
                return "variable-2";
            }

            return "variable";
        }

        if (stream.match(/:/)) {
            const currentPos = stream.pos;
            if (stream.match(/\s*[a-zA-Z_]\w*\s*\(/, false)) {
                stream.pos = currentPos;
                return "operator";
            }
            state.afterColon = true;
            return "operator";
        }

        if (stream.match(/\|/)) {
            state.afterColon = true;
            return "operator";
        }

        if (stream.match(/==|~=|>=|<=|[=+\-*/|()?#\[\]&]/)) {
            state.afterColon = false;
            return "operator";
        }

        if (stream.match(/[{}]/)) return "bracket";

        stream.next();
        return null;
    }

    return {
        startState: function () {
            return {
                tokenize: null,
                afterColon: false,
                afterTypeKeyword: false,
            };
        },

        token: function (stream, state) {
            if (state.tokenize) {
                return state.tokenize(stream, state);
            }

            return tokenize(stream, state);


        },
    };
});

CodeMirror.defineMIME("text/x-lua", "luau");
CodeMirror.defineMIME("text/x-luau", "luau");
