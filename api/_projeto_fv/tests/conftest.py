import sys
from pathlib import Path

# Mesmo padrão de api/_proposal_generator/tests: o pacote entra no sys.path.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
