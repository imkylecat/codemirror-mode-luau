import CodeMirror from "codemirror";
import "../src/index.ts";

CodeMirror.fromTextArea(
    document.getElementById("code") as HTMLTextAreaElement,
    {
        lineNumbers: true,
        mode: "luau",
    },
);
