#include <cstdio>
#include <vector>
using namespace std;

int main() {
    int n;
    if (scanf("%d", &n) != 1) return 0;
    vector<int> a(n);
    for (int i = 0; i < n; i++) scanf("%d", &a[i]);
    vector<int> b(a);
    int k = 1;
    for (int i = 1; i < n; i++) {
        if (b[i] != b[k - 1]) b[k++] = b[i];
    }
    b.resize(k);
    a = b;
    for (int i = 0; i < k; i++) printf(i ? " %d" : "%d", a[i]);
    printf("\n");
    return 0;
}
