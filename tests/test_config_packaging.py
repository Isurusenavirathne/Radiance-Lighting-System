from pathlib import Path
import tempfile
import unittest

import config


class PackagedStorageTests(unittest.TestCase):
    def test_seed_files_copy_once_and_preserve_existing_user_data(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            source_dir = root / "bundled"
            storage_dir = root / "user-data"
            source_dir.mkdir()
            storage_dir.mkdir()

            for filename in ("fixtures.db", "profiles.json", "palettes.json"):
                (source_dir / filename).write_text(f"default:{filename}", encoding="utf-8")
            (storage_dir / "profiles.json").write_text("custom profile", encoding="utf-8")

            config._seed_packaged_storage(source_dir, storage_dir)

            self.assertEqual((storage_dir / "profiles.json").read_text(encoding="utf-8"), "custom profile")
            self.assertEqual((storage_dir / "fixtures.db").read_text(encoding="utf-8"), "default:fixtures.db")
            self.assertEqual((storage_dir / "palettes.json").read_text(encoding="utf-8"), "default:palettes.json")

    def test_missing_packaged_seed_file_is_an_error(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            source_dir = root / "bundled"
            storage_dir = root / "user-data"
            source_dir.mkdir()

            with self.assertRaises(FileNotFoundError):
                config._seed_packaged_storage(source_dir, storage_dir)


if __name__ == "__main__":
    unittest.main()
