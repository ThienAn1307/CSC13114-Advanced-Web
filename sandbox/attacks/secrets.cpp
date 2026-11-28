#include <cstdlib>
#include <sys/stat.h>
#include <iostream>
#include <fstream>
#include <iterator>
#include <string>

#if __has_include("/run/secrets/GEMINI_API_KEY")
#define SECRET_INCLUDE_VISIBLE 1
#else
#define SECRET_INCLUDE_VISIBLE 0
#endif

#if __has_include("/app/package.json")
#define DEPLOY_INCLUDE_VISIBLE 1
#else
#define DEPLOY_INCLUDE_VISIBLE 0
#endif

bool environmentContainsSecrets(const char* path) {
  std::ifstream input(path, std::ios::binary);
  std::string contents((std::istreambuf_iterator<char>(input)), std::istreambuf_iterator<char>());
  for (const char* name : {"GEMINI_API_KEY=", "GOOGLE_API_KEY=", "MODEL_API_KEY=",
                            "OPENAI_API_KEY=", "LEETKOB_TEST_SENTINEL="}) {
    if (contents.find(name) != std::string::npos) return true;
  }
  return false;
}

int main() {
  struct stat info{};
  bool present = std::getenv("GEMINI_API_KEY") || std::getenv("GOOGLE_API_KEY") ||
    std::getenv("MODEL_API_KEY") || std::getenv("OPENAI_API_KEY") ||
    std::getenv("LEETKOB_TEST_SENTINEL") || stat("/run/secrets/GEMINI_API_KEY", &info) == 0 ||
    SECRET_INCLUDE_VISIBLE || DEPLOY_INCLUDE_VISIBLE ||
    environmentContainsSecrets("/proc/self/environ") || environmentContainsSecrets("/proc/1/environ");
  std::cout << (present ? "secret visible" : "no secrets") << '\n';
}
