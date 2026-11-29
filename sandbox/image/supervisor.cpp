#include <cerrno>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <sys/resource.h>
#include <sys/wait.h>
#include <unistd.h>

// The kernel counts an out-of-memory kill in the container's cgroup before it sends SIGKILL, so this
// reading cannot miss it. Docker's State.OOMKilled comes from an asynchronous event and can.
static bool outOfMemoryKilled() {
  std::FILE* events = std::fopen("/sys/fs/cgroup/memory.events", "r");
  if (!events) return false;
  char key[32];
  unsigned long long value = 0;
  bool killed = false;
  while (std::fscanf(events, "%31s %llu", key, &value) == 2)
    if (std::strcmp(key, "oom_kill") == 0) killed = value > 0;
  std::fclose(events);
  return killed;
}

// Normal exit codes are collapsed so a submission cannot impersonate a signal.
int main(int argc, char** argv) {
  if (argc != 3) return 1;
  const long cpuSeconds = std::strtol(argv[1], nullptr, 10);
  if (cpuSeconds < 1) return 1;
  const pid_t child = fork();
  if (child < 0) return 1;
  if (child == 0) {
    execl(argv[2], argv[2], static_cast<char*>(nullptr));
    _exit(127);
  }
  int status = 0;
  struct rusage usage {};
  pid_t waited;
  do {
    waited = wait4(child, &status, 0, &usage);
  } while (waited < 0 && errno == EINTR);
  if (waited != child) return 1;
  if (WIFEXITED(status)) return WEXITSTATUS(status) == 0 ? 0 : 1;
  if (WIFSIGNALED(status)) {
    if (WTERMSIG(status) == SIGKILL && outOfMemoryKilled()) return 153;
    const long long cpuMicros =
      static_cast<long long>(usage.ru_utime.tv_sec + usage.ru_stime.tv_sec) * 1000000LL +
      usage.ru_utime.tv_usec + usage.ru_stime.tv_usec;
    if (WTERMSIG(status) == SIGXCPU ||
        (WTERMSIG(status) == SIGKILL && cpuMicros >= cpuSeconds * 1000000LL)) return 152;
  }
  return 1;
}
