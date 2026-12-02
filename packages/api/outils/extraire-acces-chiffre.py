#!/usr/bin/env python3
"""ACC02: read one bounded public encrypted member; never extract to disk."""
import io
import stat
import sys
import zipfile

MAX_ARCHIVE = 64 * 1024
MAX_MEMBER = 4096


def main():
    try:
        if len(sys.argv) != 1:
            raise ValueError()
        data = sys.stdin.buffer.read(MAX_ARCHIVE + 1)
        if not data or len(data) > MAX_ARCHIVE:
            raise ValueError()
        with zipfile.ZipFile(io.BytesIO(data), 'r') as archive:
            entries = archive.infolist()
            if len(entries) != 1:
                raise ValueError()
            item = entries[0]
            mode = (item.external_attr >> 16) & 0xFFFF
            kind = stat.S_IFMT(mode)
            if (item.filename != 'invitation-chiffree.json' or item.is_dir()
                    or item.flag_bits & 1 or item.file_size < 1 or item.file_size > MAX_MEMBER
                    or item.compress_size > MAX_ARCHIVE
                    or item.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                    or kind not in (0, stat.S_IFREG)):
                raise ValueError()
            with archive.open(item, 'r') as member:
                value = member.read(MAX_MEMBER + 1)
                if len(value) != item.file_size or len(value) > MAX_MEMBER or member.read(1):
                    raise ValueError()
        sys.stdout.buffer.write(value)  # Public ciphertext JSON only; never a decrypted link.
        sys.stdout.buffer.flush()
        return 0
    except Exception:
        sys.stderr.write('access_reception_refused\n')
        return 1


if __name__ == '__main__':
    sys.exit(main())
