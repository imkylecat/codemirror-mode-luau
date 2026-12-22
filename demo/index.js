import CodeMirror from "codemirror";
import "codemirror/lib/codemirror.css";
import "./index.css";
import "../src/index.js";

CodeMirror.fromTextArea(document.getElementById("code"), {
    lineNumbers: true,
    mode: "luau",
});
