package supervisor

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAtomicFileWrites(t *testing.T) {
	root, err := os.OpenRoot(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	write := func(body string, length int64, exclusive bool) error {
		return writeFile(root, "nested/file", fileRequest{Size: length, Exclusive: exclusive}, strings.NewReader(body))
	}
	if err := write("original", 8, true); err != nil {
		t.Fatal(err)
	}
	if err := write("duplicate", 9, true); !errors.Is(err, fs.ErrExist) {
		t.Fatalf("duplicate create: %v", err)
	}
	if err := write("partial", 99, false); err == nil {
		t.Fatal("incomplete upload accepted")
	}
	b, err := fs.ReadFile(root.FS(), "nested/file")
	if err != nil || string(b) != "original" {
		t.Fatalf("original contents: %q, %v", b, err)
	}
	if err := write("", 0, false); err != nil {
		t.Fatal(err)
	}
	rows, err := fs.ReadDir(root.FS(), "nested")
	if err != nil || len(rows) != 1 {
		t.Fatal("temporary file leaked", err)
	}
}

func TestFileRoots(t *testing.T) {
	first, second := t.TempDir(), t.TempDir()
	root, err := os.OpenRoot(first)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	if err = os.Symlink(second, filepath.Join(first, "peer")); err != nil {
		t.Fatal(err)
	}
	if err = writeFile(root, "peer/note", fileRequest{Size: 1}, strings.NewReader("x")); err == nil {
		t.Fatal("peer directory accepted")
	}
	if _, err = os.Stat(filepath.Join(second, "note")); !errors.Is(err, fs.ErrNotExist) {
		t.Fatal("peer directory changed", err)
	}
	if _, err = virtualPath("/nested/../peer"); err == nil {
		t.Fatal("parent segment accepted")
	}
	for _, name := range []string{"", ".", "..", "a/b"} {
		if childName(name) {
			t.Fatalf("invalid deletion target %q", name)
		}
	}
}
