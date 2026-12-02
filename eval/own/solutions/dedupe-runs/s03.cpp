#include <cstdio>
#include <vector>
using namespace std;

int main() {
    int n;
    if (scanf("%d", &n) != 1) return 0;
    vector<int> a(n);
    for (int i = 0; i < n; i++) scanf("%d", &a[i]);
    vector<int> b;
    for (int i = 0; i < n; i++) {
        if (i == 0 || a[i] != a[i - 1]) b.push_back(a[i]);
    }
    for (size_t i = 0; i < b.size(); i++) printf(i ? " %d" : "%d", b[i]);
    printf("\n");
    return 0;
}
