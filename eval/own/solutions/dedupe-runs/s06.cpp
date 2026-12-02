#include <cstdio>

int a[100005];
int r[100005];

// Writes every element that differs from its predecessor to out; returns how many.
int squeeze(const int* in, int n, int* out) {
    int k = 0;
    for (int i = 0; i < n; i++) {
        if (i == 0 || in[i] != in[i - 1]) out[k++] = in[i];
    }
    return k;
}

int main() {
    int n;
    if (scanf("%d", &n) != 1) return 0;
    for (int i = 0; i < n; i++) scanf("%d", &a[i]);
    int k = squeeze(a, n, r);
    for (int i = 0; i < k; i++) {
        if (i > 0) putchar(' ');
        printf("%d", r[i]);
    }
    putchar('\n');
    return 0;
}
