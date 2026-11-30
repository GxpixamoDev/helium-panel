# Helium prototype

Copy this folder to your VM and run the following command inside it. Python 3 and the files in this folder are sufficient.

```sh
python3 serve.py
```

Open http://127.0.0.1:8080. When the browser runs on another computer, connect from that computer with `ssh -N -L 8080:127.0.0.1:8080 user@vm-address`. If the full Panel already uses port 8080, choose a different port with `python3 serve.py --port 8088` and adjust the browser address and forwarding command accordingly.

Create, start, stop, search and delete sample servers. Settings controls motion, and the workspace follows your device’s reduced-motion preference by default. Demo changes are stored in the browser. A 512 MiB Ubuntu guest with swap disabled used approximately 20 MiB of resident memory for the Python server during the browser test. The browser ran on the host.
