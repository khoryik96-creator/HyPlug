#!/usr/bin/env bash
# Builds whisper.cpp, the speech engine dictation reads with when it reads
# right on this processor (ai/src/hiringplug_ai/dictation/cpp.py), into a
# folder:
#
#   deploy/whisper-cpp.sh <folder>
#
# A pinned release, checked by its commit, built for any x86-64 processor
# (the processor code for each kind is built, the best for the processor
# taken when it runs) with OpenBLAS for the large products, so it reads at
# full speed on AMD processors too. The folder holds:
#
#   bin/    whisper-cli and the libraries it needs (no processor code)
#   all/    the processor code of every kind: the best this processor has
#   avx2/   only the processor code no wider than AVX2
#
# One line of its source is changed: the speech finder, which skips the
# silences, takes one thread instead of 4 (it has no option for it). It runs
# in tiny steps: waiting on each other at every one, 4 threads are no faster
# alone, and take CPUs from whoever else is being read (two people at once,
# ai/src/hiringplug_ai/dictation/cpp.py).
#
# whisper-cli finds its processor code in the folder it runs in, so running
# it in all/ or avx2/ chooses it. It is built while the server goes on
# serving (an update builds it once): with half the CPUs, at most 4
# (WHISPER_CPP_JOBS, when set, instead), so the running app keeps CPUs and memory
# (each compiler takes several hundred MB). Needs git, cmake, a C++ compiler,
# pkg-config (it finds OpenBLAS) and OpenBLAS (Debian/Ubuntu: apt-get install
# git cmake g++ pkgconf libopenblas-dev).
set -euo pipefail

VERSION=v1.8.7
COMMIT=48f628a84833905ee4a0658ee6d4a5c915ce1997

target=${1:?usage: deploy/whisper-cpp.sh <folder>}
mkdir -p "$target"
target=$(cd "$target" && pwd)
# What was built: the release and this script (its settings). Built again
# when either changed, or a part of it is missing.
stamp="$COMMIT $(sha256sum "${BASH_SOURCE[0]}" | cut -d' ' -f1)"
if [[ -f "$target/VERSION" && "$(cat "$target/VERSION")" == "$stamp" && -x "$target/bin/whisper-cli" &&
  -d "$target/all" && -d "$target/avx2" ]]; then
  echo "whisper.cpp $VERSION already in $target"
  exit 0
fi
cpus=$(getconf _NPROCESSORS_ONLN)
half=$(((cpus + 1) / 2))
jobs=${WHISPER_CPP_JOBS:-$((half < 4 ? half : 4))}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$VERSION" \
  https://github.com/ggml-org/whisper.cpp "$work/src"
got=$(git -C "$work/src" rev-parse HEAD)
if [[ "$got" != "$COMMIT" ]]; then
  echo "whisper.cpp $VERSION is commit $got, not the pinned $COMMIT: not built" >&2
  exit 1
fi
# The speech finder's threads (above). Not built should a later release write
# the line another way: look for it, and change this, then.
finder='        /*.n_thread                = */ 4,'
if [[ "$(grep -cFx -- "$finder" "$work/src/src/whisper.cpp")" != 1 ]]; then
  echo "whisper.cpp $VERSION: the speech finder's threads are not where they were: not built" >&2
  exit 1
fi
sed -i.orig 's|^        /\*\.n_thread                = \*/ 4,$|        /*.n_thread                = */ 1,|' "$work/src/src/whisper.cpp"

blas=OFF
if [[ "$(uname -s)" == "Linux" ]]; then
  blas=ON # OpenBLAS: needed (the build fails without it, rather than reading slowly)
fi
# $ORIGIN is for the linker (the program's own folder), not the shell.
# shellcheck disable=SC2016
cmake -S "$work/src" -B "$work/build" -DCMAKE_BUILD_TYPE=Release \
  -DGGML_NATIVE=OFF -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON \
  -DGGML_BLAS="$blas" -DGGML_BLAS_VENDOR=OpenBLAS \
  -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON -DCMAKE_INSTALL_RPATH='$ORIGIN' \
  -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF -DWHISPER_SDL2=OFF >/dev/null
cmake --build "$work/build" --config Release -j "$jobs" >/dev/null

built=$work/build/bin
rm -rf "${target:?}/bin" "${target:?}/all" "${target:?}/avx2"
mkdir -p "$target/bin" "$target/all" "$target/avx2"
cp "$built/whisper-cli" "$target/bin/"
# The libraries whisper-cli is linked with (found beside it: $ORIGIN).
find "$work/build" \( -name 'libwhisper.so*' -o -name 'libggml.so*' -o -name 'libggml-base.so*' \) \
  -exec cp -P {} "$target/bin/" \;
cp "$built"/libggml-cpu-*.so "$target/all/"
for kind in x64 sse42 sandybridge ivybridge piledriver haswell; do
  if [[ -f "$built/libggml-cpu-$kind.so" ]]; then
    cp "$built/libggml-cpu-$kind.so" "$target/avx2/"
  fi
done
if [[ -f "$built/libggml-blas.so" ]]; then
  cp "$built/libggml-blas.so" "$target/all/"
  cp "$built/libggml-blas.so" "$target/avx2/"
fi
echo "$stamp" >"$target/VERSION"
echo "whisper.cpp $VERSION built in $target"
