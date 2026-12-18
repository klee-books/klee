//go:build js && wasm

package main

import (
	"syscall/js"
	"github.com/klee-books/klee/source/renderer"
)

func main() {
	js.Global().Set(
		"renderMarkdown",
		js.FuncOf(func(this js.Value, args []js.Value) any {
			if len(args) == 0 {
				return ""
			}
			return renderer.Render(args[0].String())
		}),
	)

	js.Global().Set("rendererWasmReady", true)

	select {}
}
