# Linux motion test

Use an isolated Ubuntu 24.04 runner or disposable VM without private windows or data. Install Xvfb, xauth, python3-xlib and dbus-x11 with the regular build dependencies. Run as an ordinary user. The build jobs use the pinned toolchains in the hybrid workflow.

```sh
(cd native/computer-helper-linux/helper && go test -mod=readonly ./...)
bash scripts/build-helper-linux.sh x64
bash tools/hybrid/linux/test.sh build/computer-helper-linux/x64/akron-linux-helper
```

The shell creates a new local X server with TCP disabled and a private home folder. A Python test client draws a separate board and a second window. The Node runner starts the compiled Go helper with the board owner's process ID and XID. It checks pixels, negative cases and the key-release watchdog. The same movement interpreter that the application uses then observes the window, follows a disk and intercepts falling objects.

The helper reads a rectangle from the selected client, checks the current owner, controls, masks, geometry, visibility and focus, and allows one move per fresh frame. Keyboard presses expire after 150 ms without renewal. The watchdog uses a timer, so scheduling can make the observed release later. Stop requests still release the prior key when focus changes. No input event is sent using a global XTEST action in this mode. Text entry and arbitrary chords are unavailable.

The results are measurements on generated moving windows. The test clock is real. `captureToDispatchMs` and `captureToAckMs` use the helper’s monotonic timer from the start of pixel readback until dispatch and the X server’s response. The application measures individual pipeline stages with its own monotonic timer. Visible confirmations are inferred from a subsequent image. The test client reports movement hits and catches independently. The suite cannot establish physical display latency, arbitrary client compatibility or how a model would select a goal.
