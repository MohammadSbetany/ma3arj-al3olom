"""uv run pipeline validate | seed | import | youtube | faqieh [slug] | asr | books ... | chunk"""
import sys

from .common import load_env


def main() -> None:
    load_env()
    cmd, args = (sys.argv[1] if len(sys.argv) > 1 else ""), sys.argv[2:]
    from . import asr, books, curriculum, faqieh, index, youtube

    jobs = {"validate": curriculum.run_validate, "seed": curriculum.run_seed, "import": curriculum.run_import,
            "youtube": youtube.run, "faqieh": lambda: faqieh.run(*args[:1]), "asr": asr.run,
            "books": lambda: books.run(args), "chunk": index.run_chunk}
    if cmd not in jobs:
        raise SystemExit(__doc__)
    jobs[cmd]()


if __name__ == "__main__":
    main()
