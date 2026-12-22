import CodeMirror from "codemirror";
import "./index.css";
import "../src/index.js";

CodeMirror.fromTextArea(document.getElementById("code"), {
    lineNumbers: true,
    mode: "luau",
});
