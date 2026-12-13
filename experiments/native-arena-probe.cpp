// 2026-12-12 — #5/#33. Linux ARM64 feasibility probe, NOT the Inox VM.
// g++ -std=c++17 -Wall -Wextra -Werror -O2 experiments/native-arena-probe.cpp -o /tmp/inox-arena-probe
#include <sys/mman.h>
#include <unistd.h>
#include <cstdint>
#include <cstddef>
#include <cstdio>
#include <cstring>
#include <stdexcept>
#include <limits>
#include <cassert>

class Arena {
public:
    using Cell = std::int32_t;
    static constexpr std::size_t cell_bytes = 8;
    explicit Arena(std::size_t reserve, std::size_t initial)
        : page_(page_size()), reserve_(reserve) {
        if (!reserve_ || reserve_ % page_ ||
            reserve_ > static_cast<std::size_t>(std::numeric_limits<std::int32_t>::max()) ||
            !initial || initial > reserve_)
            throw std::invalid_argument("arena size");
        void* p = mmap(nullptr, reserve_, PROT_NONE,
                       MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
        if (p == MAP_FAILED) throw std::runtime_error("mmap");
        base_ = static_cast<unsigned char*>(p);
        if (!grow(initial)) {
            munmap(base_, reserve_);
            throw std::runtime_error("initial mprotect");
        }
    }
    ~Arena() { munmap(base_, reserve_); }
    Arena(const Arena&) = delete;
    Arena& operator=(const Arena&) = delete;
    bool grow(std::size_t bytes) {
        if (bytes > reserve_) return false;
        const auto target = ((bytes + page_ - 1) / page_) * page_;
        if (target <= accessible_) return true;
        if (mprotect(base_ + accessible_, target - accessible_,
                     PROT_READ | PROT_WRITE) != 0) return false;
        accessible_ = target;
        return true;
    }
    unsigned char* ptr(Cell c) const {
        if (c < 0 || static_cast<std::size_t>(c) >= accessible_ / cell_bytes)
            throw std::out_of_range("Cell");
        return base_ + static_cast<std::size_t>(c) * cell_bytes;
    }
    Cell cell(const void* p) const {
        const auto address = reinterpret_cast<std::uintptr_t>(p);
        const auto base = reinterpret_cast<std::uintptr_t>(base_);
        if (address < base || address - base >= accessible_ ||
            (address - base) % cell_bytes)
            throw std::out_of_range("pointer");
        return static_cast<Cell>((address - base) / cell_bytes);
    }
    std::size_t accessible() const { return accessible_; }
    std::size_t reserved() const { return reserve_; }
    static std::size_t page_size() {
        const long p = sysconf(_SC_PAGESIZE);
        if (p <= 0) throw std::runtime_error("page size");
        return static_cast<std::size_t>(p);
    }
private:
    std::size_t page_, reserve_, accessible_ = 0;
    unsigned char* base_ = nullptr;
};
template<class F> void rejects(F f) {
    bool rejected = false;
    try { f(); } catch (const std::out_of_range&) { rejected = true; }
    assert(rejected);
}
int main() {
    static_assert(sizeof(Arena::Cell) == 4);
    static_assert(sizeof(std::uint64_t) == Arena::cell_bytes);
    const auto page = Arena::page_size();
    const auto limit = (static_cast<std::size_t>(INT32_MAX) / page) * page;
    Arena a(limit, 64 * 1024);
    Arena b(16 * page, page);
    assert(a.ptr(0) != b.ptr(0));
    // Cell zero is reserved by the VM; probe starts at cell 8.
    constexpr Arena::Cell text = 8, reference = 12;
    auto* borrowed = a.ptr(text);
    std::memcpy(borrowed, "Inox", 5);
    std::uint32_t words[2] = {static_cast<std::uint32_t>(text), 0x12345678};
    std::memcpy(a.ptr(reference), words, sizeof words);
    assert(a.cell(borrowed) == text);
    assert(a.cell(a.ptr(reference)) == reference);
    assert(a.grow(1024 * 1024));
    assert(a.ptr(text) == borrowed && std::strcmp(reinterpret_cast<char*>(borrowed), "Inox") == 0);
    for (std::size_t c = 64 * 1024 / 8; c < a.accessible() / 8; ++c) {
        std::uint64_t value;
        std::memcpy(&value, a.ptr(static_cast<Arena::Cell>(c)), sizeof value);
        assert(value == 0);
    }
    // A data image copied to a different virtual base retains logical references.
    std::memcpy(b.ptr(text), a.ptr(text), 5);
    std::memcpy(b.ptr(reference), a.ptr(reference), sizeof words);
    std::uint32_t restored[2];
    std::memcpy(restored, b.ptr(reference), sizeof restored);
    assert(restored[1] == words[1] && restored[0] == text);
    assert(std::strcmp(reinterpret_cast<char*>(b.ptr(restored[0])), "Inox") == 0);
    rejects([&]{ a.ptr(-1); });
    rejects([&]{ a.ptr(static_cast<Arena::Cell>(a.accessible()/8)); });
    rejects([&]{ a.cell(b.ptr(text)); });
    rejects([&]{ a.cell(borrowed+1); });
    rejects([&]{ a.cell(nullptr); });
    assert(!a.grow(a.reserved()+page));
    assert(a.accessible() == 1024 * 1024 && a.ptr(text) == borrowed);
    std::printf("PASS: Cell=%zu bytes, payload=%zu bytes, page=%zu, reserve=%zu, accessible=%zu\n",
                sizeof(Arena::Cell), Arena::cell_bytes, page, a.reserved(), a.accessible());
    std::printf("PASS: stable pointers, zero new pages, image relocation, bounds, alignment, rejected overflow\n");
    std::printf("bases: %p / %p\n", static_cast<void*>(a.ptr(0)), static_cast<void*>(b.ptr(0)));
}
