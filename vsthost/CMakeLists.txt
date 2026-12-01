# nabbit-vsthost: Nabbit's VST3 plugin host (see README.md).
cmake_minimum_required(VERSION 3.19)
project(nabbit-vsthost LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# The VST3 SDK (MIT licence): git clone --recursive https://github.com/steinbergmedia/vst3sdk
set(VST3_SDK_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/vst3sdk" CACHE PATH "Path to the VST3 SDK")
if(NOT EXISTS "${VST3_SDK_ROOT}/CMakeLists.txt")
  message(FATAL_ERROR "VST3 SDK not found at ${VST3_SDK_ROOT}. Clone it there (see README.md) or pass -DVST3_SDK_ROOT=...")
endif()

# Only the SDK's libraries: no example plugins, no VSTGUI, no validator.
set(SMTG_ENABLE_VST3_PLUGIN_EXAMPLES OFF CACHE BOOL "" FORCE)
set(SMTG_ENABLE_VST3_HOSTING_EXAMPLES OFF CACHE BOOL "" FORCE)
set(SMTG_ENABLE_VSTGUI_SUPPORT OFF CACHE BOOL "" FORCE)
set(SMTG_ADD_VSTGUI OFF CACHE BOOL "" FORCE)
set(SMTG_RUN_VST_VALIDATOR OFF CACHE BOOL "" FORCE)
set(SMTG_CREATE_PLUGIN_LINK OFF CACHE BOOL "" FORCE)
add_subdirectory("${VST3_SDK_ROOT}" vst3sdk EXCLUDE_FROM_ALL)

add_executable(nabbit-vsthost src/main.cpp)
target_compile_definitions(nabbit-vsthost PRIVATE UNICODE _UNICODE)

# The SDK's hosting helpers, memory stream and VST3 interface IDs, compiled in directly (the SDK's own library targets for
# them differ between SDK versions). Only the files this SDK has are used.
set(SDK "${VST3_SDK_ROOT}/public.sdk/source")
set(NABBIT_SDK_SOURCES "")
foreach(f
    common/memorystream.cpp vst/vstinitiids.cpp
    vst/hosting/module.cpp vst/hosting/module_win32.cpp vst/hosting/plugprovider.cpp vst/hosting/hostclasses.cpp
    vst/hosting/processdata.cpp vst/hosting/parameterchanges.cpp vst/hosting/connectionproxy.cpp
    vst/hosting/pluginterfacesupport.cpp vst/hosting/eventlist.cpp vst/utility/stringconvert.cpp)
  if(EXISTS "${SDK}/${f}")
    list(APPEND NABBIT_SDK_SOURCES "${SDK}/${f}")
  endif()
endforeach()
target_sources(nabbit-vsthost PRIVATE ${NABBIT_SDK_SOURCES})
target_include_directories(nabbit-vsthost PRIVATE "${VST3_SDK_ROOT}")
target_link_libraries(nabbit-vsthost PRIVATE sdk_common base pluginterfaces)
target_link_libraries(nabbit-vsthost PRIVATE ole32 user32)

# Put the finished host where Nabbit looks for it: <Nabbit>\bin\nabbit-vsthost.exe
add_custom_command(TARGET nabbit-vsthost POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E make_directory "${CMAKE_CURRENT_SOURCE_DIR}/../bin"
  COMMAND ${CMAKE_COMMAND} -E copy "$<TARGET_FILE:nabbit-vsthost>" "${CMAKE_CURRENT_SOURCE_DIR}/../bin/nabbit-vsthost.exe")
