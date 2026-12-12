# Development shell for NixOS and other Nix users.
#
# gpui links against libxcb and libxkbcommon at build time and dlopens
# wayland, libvulkan, and libGL at run time: its wgpu renderer draws through
# Vulkan, or through GLES on libEGL (libglvnd, the libGL package) where there
# is no Vulkan driver. `nix-shell` puts all of them on the path so
# `cargo test --workspace` and `cargo run -p scoria` work. The Rust toolchain
# does not come from here; the app needs rustc 1.100 or newer (gpui 0.3.0).
{
  pkgs ? import <nixpkgs> { },
}:
let
  runtimeLibs = with pkgs; [
    libxcb
    libxkbcommon
    wayland
    vulkan-loader
    libGL
    fontconfig
    freetype
    # The Audio recorder's microphone: cpal's ALSA host links alsa-lib, and
    # PipeWire or PulseAudio answer through their ALSA plugins.
    alsa-lib
  ];
in
pkgs.mkShell {
  nativeBuildInputs = with pkgs; [
    pkg-config
  ];
  buildInputs = runtimeLibs;
  shellHook = ''
    export LD_LIBRARY_PATH="${pkgs.lib.makeLibraryPath runtimeLibs}:/run/opengl-driver/lib''${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  '';
}
