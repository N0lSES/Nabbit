# nabbit-keys: tells Nabbit which keys go down, for the typing effect on OpenRGB keyboards (see README.md).
cmake_minimum_required(VERSION 3.19)
project(nabbit-keys LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
add_executable(nabbit-keys WIN32 src/main.cpp)
target_compile_definitions(nabbit-keys PRIVATE UNICODE _UNICODE WIN32_LEAN_AND_MEAN)
target_link_libraries(nabbit-keys PRIVATE user32)
if(MSVC)
  # The C runtime built in (one .exe, nothing else to install).
  set_property(TARGET nabbit-keys PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
endif()
# Copied to ..\bin\nabbit-keys.exe, where Nabbit finds it.
add_custom_command(TARGET nabbit-keys POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E make_directory "${CMAKE_CURRENT_SOURCE_DIR}/../bin"
  COMMAND ${CMAKE_COMMAND} -E copy "$<TARGET_FILE:nabbit-keys>" "${CMAKE_CURRENT_SOURCE_DIR}/../bin/nabbit-keys.exe")
