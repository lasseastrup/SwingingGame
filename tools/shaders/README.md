# What a PC with Windows makes of the shaders

On a PC with Windows, Chrome, Edge and Firefox translate every shader for Direct3D and have Microsoft's compiler (FXC,
`d3dcompiler_47.dll`) make it. That compiler knows no functions: whatever is called is written out in full, wherever it
is called from, with everything that it calls in turn. A phone does nothing of the kind, nor does the browser of the
harness, so nobody noticed what the car's paint had come to: 16,209 instructions, and 49 seconds
(docs/DESIGN.md §15.7). Nor that it would not have the smoke at all, which cost every PC with Windows the picture.

## Whether it takes them

```bash
SHADERS=shots/shaders npx vitest run tests/app/graphicsCard.test.ts   # every program in a file, as the driver gets it; index.txt has their weights
node tools/shaders/ask.mjs shots/shaders                              # what the browser of this machine says to each
```

On a machine with Windows that is the Chrome that is installed, Direct3D 11 and Microsoft's compiler, with or without a
graphics card. `.github/workflows/pages.yml` does it with every push, and publishes nothing that has a program turned
down. Anywhere else it says no more than that the shaders are in order.

A refusal is easy to overlook. The program counts as linked; the reason is in its log only, three.js prints that as a
warning, and all is well until something is drawn with it:

```
(236,12-121): error X4532: cannot map expression to vs_5_0 instruction set
Warning: D3D shader compilation failed with default flags. (vs_5_0)
 Retrying with skip validation
…
Internal D3D11 error: HRESULT: 0x80004005: Error compiling dynamic vertex executable
GL_CONTEXT_LOST_KHR: Context has been lost.
```

(It was overlooked here too: the first list of times that this compiler wrote for us had it in it, on one line of a
hundred, and was read for the times.) Warnings of the kind *use of potentially uninitialized variable (f_sunReaches)* are
none: that is what it says to a function with more than one `return`.

## How long they are

`weigh.mjs` guesses how many instructions a shader will be, by reading it. `tests/app/graphicsCard.test.ts` has three.js
write out every program of the game, with a graphics card that exists on paper (`tests/render/paperCard.ts`), and lets
none be longer than 5,000. When one is, it says which functions it is made of:

```
hero: 16363 (hash1 830 times: 5188, vnoise 100 times: 2656, paintAt 4 times: 1509, eye 2 times: 681, …)
```

### What the compiler says itself

Measured in the container on 25 December 2026, four programs at a time on four cores (so a time may be a third off,
and a PC's will be others; the instructions are what they are):

| Pixel shader | Before | Now |
| --- | --- | --- |
| The car in the city | 16,209 instructions, 48.9 s | body 3,468, 4.9 s; face 2,831, 2.6 s; everything else 2,538, 2.4 s |
| The car on a set | 15,402, 41.1 s | 2,943, 3.7 s; 2,286, 1.7 s; 1,880, 1.5 s |
| Buildings | 6,354, 5.7 s | 3,870, 4.8 s (3.6 s with the machine to itself) |
| People | 2,710, 1.9 s | 2,605, 2.3 s |
| Ground | 2,402, 1.6 s | 2,296, 1.7 s |
| All programs of the game, both shaders | 56 in 115 s | 61 in 46 s |

On a real Windows, one of GitHub's machines with four cores, three at a time, it is quicker: 4.1 s for the car's body, 3.6 s
for the buildings, and 12 s for all 61.

Over the car's one program the compiler also took 391 MB of memory. The time grows faster than the length: two or three
times as long over a shader of twice the size.

**The guess** was held against that for every pixel shader of more than a hundred instructions, 35 of the programs before
and 39 of those now. It is never further off than 18 %, and mostly by less than 7. Short vertex shaders are longer than
it thinks, by half or more, for all that three.js does with matrices; they are short all the same.

It counts operators and what the built-in functions come to, each function as often as it is written out, and a loop
once, because the compiler leaves loops standing. It takes nothing from anything but the source, so a new kind of
construction may fool it. Then ask the compiler.

## Asking the compiler without a Windows

It runs on Linux under Wine, and there it counts its instructions for us. What was used:

- `apt-get install wine64 gcc-mingw-w64-x86-64`, and the wheel `kivy_deps.angle` from PyPI for 64-bit Windows, which holds
  ANGLE (`libEGL.dll`, `libGLESv2.dll`: what a browser translates its shaders with) and Microsoft's `d3dcompiler_47.dll`.
- A small Windows program that opens a WebGL 2 context on ANGLE's Direct3D 11 back end (Wine has a Direct3D 11 that draws
  in software) and links each pair of files that `SHADERS=` has written.
- In place of `d3dcompiler_47.dll` another one of that name that hands every call on to the real one, takes the time, and
  reads the instructions off its disassembly (*Approximately 3468 instruction slots used*). `WINEDLLOVERRIDES=d3dcompiler_47=n`
  makes Wine take it rather than its own.

Look for `error` in what it writes before looking at the times.
