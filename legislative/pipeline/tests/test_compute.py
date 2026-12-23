"""統計的單元測試：python3 -I legislative/pipeline/tests/test_compute.py"""

import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from compute import adjusted_rand, ideal_points, louvain  # noqa: E402


class Communities(unittest.TestCase):
    def test_two_cliques_with_a_weak_bridge(self):
        edges = [(i, j, 1.0) for i in range(4) for j in range(i + 1, 4)]
        edges += [(i, j, 1.0) for i in range(4, 8) for j in range(i + 1, 8)]
        edges.append((3, 4, 0.1))
        labels = louvain(8, edges)
        self.assertEqual(len(set(labels[:4])), 1)
        self.assertEqual(len(set(labels[4:])), 1)
        self.assertNotEqual(labels[0], labels[7])

    def test_deterministic(self):
        edges = [(i, (i * 7 + 3) % 20, 1.0 + (i % 3)) for i in range(20) if i != (i * 7 + 3) % 20]
        self.assertEqual(louvain(20, edges), louvain(20, edges))

    def test_adjusted_rand(self):
        self.assertEqual(adjusted_rand([0, 0, 1, 1], ["a", "a", "b", "b"]), 1.0)
        self.assertLess(adjusted_rand([0, 1, 0, 1, 0, 1], ["a", "a", "a", "b", "b", "b"]), 0.1)


class IdealPoints(unittest.TestCase):
    def test_two_blocs_separate_on_first_axis(self):
        m = [[1, 1, -1, 1, -1] for _ in range(5)] + [[-1, -1, 1, -1, 1] for _ in range(5)]
        first = ideal_points(m)[0]
        self.assertTrue(all(x * first[0] > 0 for x in first[:5]))
        self.assertTrue(all(x * first[0] < 0 for x in first[5:]))


if __name__ == "__main__":
    unittest.main()
